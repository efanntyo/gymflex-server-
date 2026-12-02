// New synthetic walkthrough: two real CLI processes, one temporary SQLite database.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await mkdtemp(join(tmpdir(), 'gymflex-sqlite-demo-'));
const database = join(directory, 'bookings.sqlite');
let current;

async function stop(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  const force = setTimeout(() => child.kill('SIGKILL'), 5000);
  try { child.kill('SIGTERM'); await exited; }
  finally { clearTimeout(force); }
}

async function start() {
  const environment = { ...process.env, PORT: '0', GYMFLEX_DB: database };
  delete environment.GYMFLEX_MEMBERS; // This isolated persistence walkthrough uses open demo mode.
  const child = spawn(process.execPath, ['src/server.mjs'], {
    cwd: root, env: environment,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  current = child; // Track immediately so startup failure also reaches cleanup.
  return new Promise((resolve, reject) => {
    let output = '', errors = '';
    const timeout = setTimeout(() => finish(new Error(`SQLite demo startup timed out: ${errors}`)), 10000);
    const onError = error => finish(error);
    const onExit = code => finish(new Error(`SQLite demo exited before readiness (${code}): ${errors}`));
    const onData = chunk => {
      output += chunk;
      const address = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (address) finish(null, address[0]);
    };
    function finish(error, address) {
      clearTimeout(timeout);
      child.off('error', onError);
      child.off('exit', onExit);
      child.stdout.off('data', onData);
      if (error) reject(error); else resolve({ child, address });
    }
    child.once('error', onError);
    child.once('exit', onExit);
    child.stdout.on('data', onData);
    child.stderr.on('data', chunk => { errors = (errors + chunk).slice(-4096); });
  });
}

const post = memberId => ({ method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ classId: 'strength-101', memberId }) });
const request = async (base, path, init) => {
  const response = await fetch(base + path, { ...init, signal: AbortSignal.timeout(5000) });
  return { status: response.status, body: await response.json() };
};
let summary;
try {
  const first = await start();
  const booked = await request(first.address, '/bookings', post('demo-persistent'));
  assert.equal(booked.status, 201);
  assert.equal((await request(first.address, '/classes')).body[0].remaining, 1);
  await stop(first.child);
  await access(database);

  const second = await start();
  assert.notEqual(second.child.pid, first.child.pid);
  const afterRestart = await request(second.address, '/classes');
  assert.equal(afterRestart.body[0].remaining, 1);
  const duplicate = await request(second.address, '/bookings', post('demo-persistent'));
  assert.equal(duplicate.status, 409);
  const cancelled = await request(second.address, `/bookings?id=${booked.body.id}`, { method: 'DELETE' });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.cancelled, booked.body.id);
  const afterCancel = await request(second.address, '/classes');
  assert.equal(afterCancel.body[0].remaining, 2);
  const replacement = await request(second.address, '/bookings', post('demo-replacement'));
  assert.equal(replacement.status, 201);
  assert.equal((await request(second.address, '/classes')).body[0].remaining, 1);
  summary = { synthetic: true, checks_passed: true, mode: 'sqlite', server_starts: 2,
    http_statuses: [booked.status, duplicate.status, cancelled.status, replacement.status],
    remaining_after_restart: 1, remaining_after_cancel: 2, final_remaining: 1 };
} finally {
  try { await stop(current); }
  finally { await rm(directory, { recursive: true, force: true }); }
}
await assert.rejects(access(directory), { code: 'ENOENT' });
console.log(JSON.stringify({ ...summary, temporary_database_removed: true }, null, 2));
