// Original synthetic CLI reprovisioning walkthrough; no automatic token issuer/rotation.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, access, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await mkdtemp(join(tmpdir(), 'gymflex-expiry-restart-'));
const database = join(directory, 'bookings.sqlite');
const originalToken = 'synthetic-original-token-000000000000000';
const replacementToken = 'synthetic-replacement-token-000000000000';
const memberId = 'synthetic-owner';
const pids = [];
let current;

async function stop(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  const force = setTimeout(() => child.kill('SIGKILL'), 5000);
  try { child.kill('SIGTERM'); await exited; }
  finally { clearTimeout(force); }
}
async function start(credentials) {
  const child = spawn(process.execPath, ['src/server.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: '0', GYMFLEX_DB: database, GYMFLEX_MEMBERS: JSON.stringify(credentials) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  current = child;
  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => finish(new Error('CLI startup timed out')), 10000);
    const onError = () => finish(new Error('CLI process could not start'));
    const onExit = () => finish(new Error('CLI exited before readiness'));
    const onData = chunk => {
      output = (output + chunk).slice(-4096);
      const address = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (address) finish(null, address[0]);
    };
    function finish(error, address) {
      clearTimeout(timeout); child.off('error', onError); child.off('exit', onExit); child.stdout.off('data', onData);
      if (error) reject(error); else { pids.push(child.pid); resolve({ child, address }); }
    }
    child.once('error', onError); child.once('exit', onExit); child.stdout.on('data', onData);
    child.stderr.on('data', () => {}); // Never include credential/environment diagnostics in output.
  });
}
async function request(base, path, method = 'GET', token, body) {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(5000),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, challenge: response.headers.get('www-authenticate'), body: await response.json() };
}
const credential = (token, expiresAt) => [{ memberId, token, expiresAt }];
let summary;
try {
  const first = await start(credential(originalToken, Date.now() + 3_600_000));
  const booked = await request(first.address, '/bookings', 'POST', originalToken, { classId: 'strength-101', memberId });
  assert.equal(booked.status, 201); assert.equal(booked.body.memberId, memberId);
  assert.equal((await request(first.address, '/classes')).body[0].remaining, 1);
  await stop(first.child); assert.equal(first.child.exitCode, 0);
  await access(database);

  // This explicit past timestamp tests CLI expiry configuration; no wall-clock wait is claimed.
  const second = await start(credential(originalToken, 0));
  const path = `/bookings?id=${booked.body.id}`;
  assert.equal((await request(second.address, '/classes')).body[0].remaining, 1);
  const expired = await request(second.address, path, 'DELETE', originalToken);
  assert.deepEqual(expired, { status: 401, challenge: 'Bearer', body: { error: 'Authentication required' } });
  const notProvisioned = await request(second.address, path, 'DELETE', replacementToken);
  assert.equal(notProvisioned.status, 401);
  assert.equal((await request(second.address, '/classes')).body[0].remaining, 1);
  await stop(second.child); assert.equal(second.child.exitCode, 0);

  const third = await start(credential(replacementToken, Date.now() + 3_600_000));
  assert.equal((await request(third.address, '/classes')).body[0].remaining, 1);
  const removed = await request(third.address, path, 'DELETE', originalToken);
  assert.equal(removed.status, 401);
  const owned = await request(third.address, path, 'DELETE', replacementToken);
  assert.equal(owned.status, 200); assert.deepEqual(owned.body, { cancelled: booked.body.id });
  assert.equal((await request(third.address, '/classes')).body[0].remaining, 2);
  await stop(third.child); assert.equal(third.child.exitCode, 0);
  assert.equal(new Set(pids).size, 3);
  const bytes = await readFile(database);
  assert.equal(bytes.includes(Buffer.from(originalToken)), false);
  assert.equal(bytes.includes(Buffer.from(replacementToken)), false);
  summary = { synthetic: true, checks_passed: true, server_starts: 3,
    provisioning: 'manual configuration and complete restart', expired_stage_uses_explicit_past_timestamp: true,
    http_statuses: [booked.status, expired.status, notProvisioned.status, removed.status, owned.status],
    remaining_after_expired_restart: 1, remaining_after_replacement_restart: 1, final_remaining: 2,
    previous_process_stopped_before_replacement: true, raw_tokens_absent_from_database: true };
} finally { try { await stop(current); } finally { await rm(directory, { recursive: true, force: true }); } }
await assert.rejects(access(directory), { code: 'ENOENT' });
console.log(JSON.stringify({ ...summary, temporary_database_removed: true }, null, 2));
