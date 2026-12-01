import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteStore } from '../src/sqlite-store.mjs';

const post = memberId => ({ method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ classId: 'strength-101', memberId }) });

async function database(t) {
  const dir = await mkdtemp(join(tmpdir(), 'gymflex-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return join(dir, 'bookings.sqlite');
}
async function server(t, path) {
  const child = spawn(process.execPath, ['src/server.mjs'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: '0', GYMFLEX_DB: path }, stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  });
  return new Promise((resolve, reject) => {
    let output = '', errors = '';
    const timer = setTimeout(() => reject(new Error(`Server timeout: ${errors}`)), 10000);
    child.stderr.on('data', chunk => { errors += chunk; });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Server exited ${code}: ${errors}`)); });
    child.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
  });
}

test('SQLite survives reopening; rollback preserves capacity after errors', async t => {
  const path = await database(t);
  let store = createSqliteStore(path);
  try {
    const first = store.book('strength-101', 'm1');
    assert.throws(() => store.book('missing', 'm2'), { status: 404 });
    assert.throws(() => store.book('strength-101', 'm1'), { status: 409 });
    store.close();
    store = createSqliteStore(path);
    assert.equal(store.listClasses()[0].remaining, 1);
    store.book('strength-101', 'm2');
    assert.throws(() => store.book('strength-101', 'm3'), { status: 409 });
    assert.equal(store.cancel(first.id), true);
    assert.equal(store.cancel(first.id), false);
    store.book('strength-101', 'm3');
    assert.equal(store.listClasses()[0].remaining, 0);
  } finally { store.close(); }
});

test('two independent HTTP server processes share capacity and cancellation', async t => {
  const path = await database(t);
  const bases = [await server(t, path), await server(t, path)];
  const request = (base, path, options) => fetch(base + path, { ...options, signal: AbortSignal.timeout(10000) });
  const responses = await Promise.all(Array.from({ length: 24 }, (_, i) =>
    request(bases[i % 2], '/bookings', post(`m${i}`))));
  assert.equal(responses.filter(r => r.status === 201).length, 2);
  assert.equal(responses.filter(r => r.status === 409).length, 22);
  const booked = await responses.find(r => r.status === 201).json();
  assert.equal((await request(bases[1], '/bookings', post(booked.memberId))).status, 409);
  for (const base of bases) assert.equal((await (await request(base, '/classes')).json())[0].remaining, 0);
  assert.equal((await request(bases[1], `/bookings?id=${booked.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await request(bases[0], '/bookings', post('replacement'))).status, 201);
  assert.equal((await request(bases[0], '/bookings?id=missing', { method: 'DELETE' })).status, 404);
});

test('newer database schemas are rejected without downgrading', async t => {
  const path = await database(t);
  const db = new DatabaseSync(path);
  db.exec('PRAGMA user_version = 2');
  assert.throws(() => createSqliteStore(path), /newer/);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 2);
  db.close();
});

test('writer lock returns retryable HTTP 503 and recovers without losing capacity', async t => {
  const { createServer } = await import('../src/server.mjs');
  const path = await database(t);
  const store = createSqliteStore(path, { busyTimeoutMs: 10 });
  const locker = new DatabaseSync(path);
  t.after(() => { locker.close(); store.close(); });
  const app = createServer({ store });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => app.close(resolve)));
  const base = `http://127.0.0.1:${app.address().port}`;
  locker.exec('BEGIN IMMEDIATE');
  try {
    for (const [route, init] of [['/bookings', post('blocked')],
        ['/bookings?id=missing', { method: 'DELETE' }]]) {
      const response = await fetch(base + route, init);
      assert.equal(response.status, 503);
      assert.equal(response.headers.get('retry-after'), '1');
      assert.deepEqual(await response.json(), { error: 'Database temporarily unavailable' });
    }
  } finally { locker.exec('ROLLBACK'); }
  locker.exec('BEGIN EXCLUSIVE');
  try {
    const blockedRead = await fetch(base + '/classes');
    assert.equal(blockedRead.status, 503);
    assert.equal(blockedRead.headers.get('retry-after'), '1');
  } finally { locker.exec('ROLLBACK'); }
  const response = await fetch(base + '/bookings', post('recovered'));
  assert.equal(response.status, 201);
  assert.equal((await (await fetch(base + '/classes')).json())[0].remaining, 1);
});


test('busy timeout configuration rejects unsafe values before opening a database', () => {
  for (const busyTimeoutMs of [-1, 60001, 1.5, NaN, true]) {
    assert.throws(() => createSqliteStore(':memory:', { busyTimeoutMs }), RangeError);
  }
});
