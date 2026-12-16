// Original two-process boundary demonstration: bookings persist, revocation does not.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, access, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const directory = await mkdtemp(join(tmpdir(), 'gymflex-revoke-restart-'));
const database = join(directory, 'bookings.sqlite');
const token = 'synthetic-restart-token-0000000000000000';
let current;
async function stop(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  const timeout = setTimeout(() => child.kill('SIGKILL'), 5000);
  try { child.kill('SIGTERM'); await exited; } finally { clearTimeout(timeout); }
}
async function start() {
  const child = fork(new URL('./fixtures/revocation-process.mjs', import.meta.url), [database], {
    execArgv: [], silent: true,
    env: { PATH: process.env.PATH || '', ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) }
  });
  current = child;
  child.stdout.resume(); child.stderr.resume();
  const ready = await receive(child, 'ready');
  assert.equal(Number.isInteger(ready.port) && ready.port > 0, true);
  return { child, base: `http://127.0.0.1:${ready.port}` };
}
function receive(child, type) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('Demo child response timed out')), 7000);
    const onExit = () => finish(new Error('Demo child exited before response'));
    const onError = () => finish(new Error('Demo child could not start'));
    const onMessage = message => {
      if (message?.type === type) finish(null, message);
    };
    function finish(error, message) {
      clearTimeout(timeout); child.off('exit', onExit); child.off('error', onError); child.off('message', onMessage);
      if (error) reject(error); else resolve(message);
    }
    child.once('exit', onExit); child.once('error', onError); child.on('message', onMessage);
  });
}
async function request(base, path, method = 'GET', supplied = token, payload) {
  const r = await fetch(base + path, { method, signal: AbortSignal.timeout(5000),
    headers: { authorization: `Bearer ${supplied}`, 'content-type': 'application/json' },
    ...(payload ? { body: JSON.stringify(payload) } : {}) });
  return { status: r.status, challenge: r.headers.get('www-authenticate'), body: await r.json() };
}
let summary;
try {
  const first = await start();
  const payload = { classId: 'strength-101', memberId: 'synthetic-owner' };
  const booked = await request(first.base, '/bookings', 'POST', token, payload);
  assert.equal(booked.status, 201);
  const cancelledPath = `/bookings?id=${booked.body.id}`;
  const response = receive(first.child, 'revoked'); first.child.send({ type: 'revoke' });
  assert.equal((await response).changed, true);
  const denied = await request(first.base, cancelledPath, 'DELETE');
  assert.deepEqual(denied, { status: 401, challenge: 'Bearer', body: { error: 'Authentication required' } });
  assert.equal((await request(first.base, '/classes')).body[0].remaining, 1);
  await stop(first.child); assert.equal(first.child.exitCode, 0);
  await access(database);
  const second = await start();
  assert.equal((await request(second.base, '/classes')).body[0].remaining, 1);
  const unknown = await request(second.base, cancelledPath, 'DELETE', 'synthetic-unknown-token-0000000000000000');
  assert.equal(unknown.status, 401); // Auth still enabled; reset is not accidental open mode.
  const duplicate = await request(second.base, '/bookings', 'POST', token, payload);
  assert.equal(duplicate.status, 409); // Same token authorized; old booking still present.
  const owner = await request(second.base, cancelledPath, 'DELETE');
  assert.deepEqual(owner, { status: 200, challenge: null, body: { cancelled: booked.body.id } });
  assert.equal((await request(second.base, '/classes')).body[0].remaining, 2);
  await stop(second.child); assert.equal(second.child.exitCode, 0);
  const bytes = await readFile(database); assert.equal(bytes.includes(Buffer.from(token)), false);
  summary = { synthetic: true, checks_passed: true, server_starts: 2,
    before_restart_statuses: [booked.status, denied.status],
    after_restart_statuses: [unknown.status, duplicate.status, owner.status],
    sqlite_booking_retained: true, same_token_reauthorized_after_restart: true,
    auth_still_enabled_after_restart: true, first_process_stopped_before_second: true,
    raw_token_absent_from_database: true, final_remaining: 2,
    limitation: 'Revocation is instance-local, not durable or shared.' };
} finally { try { await stop(current); } finally { await rm(directory, { recursive: true, force: true }); } }
await assert.rejects(access(directory), { code: 'ENOENT' });
console.log(JSON.stringify({ ...summary, temporary_database_removed: true }, null, 2));
