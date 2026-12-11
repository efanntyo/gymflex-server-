import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { mkdtemp, rm, access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createMemberAuthenticator } from '../src/auth.mts';
import { createServer } from '../src/server.mjs';
import { createSqliteStore } from '../src/sqlite-store.mjs';
const alice = 'synthetic-alice-token-0000000000000000', bob = 'synthetic-bob-token-000000000000000000';
const header = token => ({ authorization: `Bearer ${token}`, 'content-type': 'application/json' });

test('optional expiry is inclusive and snapshotted independently of caller mutations', () => {
  let now = 99;
  const credentials = [{ memberId: 'alice', token: alice, expiresAt: 100 }, { memberId: 'bob', token: bob }];
  const auth = createMemberAuthenticator(credentials, { now: () => now });
  credentials[0].expiresAt = 10000;
  assert.equal(auth(`Bearer ${alice}`), 'alice'); now = 100;
  assert.throws(() => auth(`Bearer ${alice}`), { status: 401, message: 'Authentication required', challenge: 'Bearer' });
  now = 101; assert.throws(() => auth(`Bearer ${alice}`), { status: 401 });
  assert.equal(auth(`Bearer ${bob}`), 'bob');
  assert.throws(() => createMemberAuthenticator([{ memberId: 'alice', token: alice, expiresAt: 0 }])(`Bearer ${alice}`), { status: 401 });
});

test('invalid expiry/configured clock fails closed without leaking values', () => {
  for (const expiresAt of [null, '100', -1, 1.5, true, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => createMemberAuthenticator([{ memberId: 'alice', token: alice, expiresAt }]), /Invalid or duplicate/);
  }
  assert.throws(() => createMemberAuthenticator([{ memberId: 'alice', token: alice }], { now: 3 }), /clock/);
  for (const now of [() => NaN, () => -1, () => 1.5, () => { throw new Error(alice); }]) {
    const auth = createMemberAuthenticator([{ memberId: 'alice', token: alice }], { now });
    assert.throws(() => auth(`Bearer ${alice}`), { status: 401, message: 'Authentication required' });
  }
});

for (const mode of ['memory', 'sqlite']) {
  async function fixture(t, credentialClock) {
    const directory = await mkdtemp(join(tmpdir(), 'gymflex-expiry-test-'));
    const store = mode === 'sqlite' ? createSqliteStore(join(directory, 'demo.sqlite')) : undefined;
    const app = createServer({ store, members: [{ memberId: 'alice', token: alice, expiresAt: 100 }, { memberId: 'bob', token: bob }], credentialClock });
    await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
    t.after(async () => { await new Promise(resolve => app.close(resolve)); store?.close(); await rm(directory, { recursive: true, force: true }); });
    return { app, store, base: `http://127.0.0.1:${app.address().port}` };
  }
  test(`${mode}: expired credentials cannot book/cancel and ownership/capacity remain intact`, async t => {
    let now = 99;
    const f = await fixture(t, () => now);
    const payload = { classId: 'strength-101', memberId: 'alice' };
    let response = await fetch(f.base + '/bookings', { method: 'POST', headers: header(alice), body: JSON.stringify(payload) });
    assert.equal(response.status, 201); const booking = await response.json();
    now = 100;
    for (const [path, method, body] of [['/bookings', 'POST', JSON.stringify(payload)], [`/bookings?id=${booking.id}`, 'DELETE']]) {
      response = await fetch(f.base + path, { method, headers: header(alice), body });
      assert.equal(response.status, 401); assert.equal(response.headers.get('www-authenticate'), 'Bearer');
      assert.deepEqual(await response.json(), { error: 'Authentication required' });
    }
    response = await fetch(f.base + `/bookings?id=${booking.id}`, { method: 'DELETE', headers: header(bob) });
    assert.equal(response.status, 404); await response.json();
    assert.equal((await (await fetch(f.base + '/classes')).json())[0].remaining, 1);
    response = await fetch(f.base + '/bookings', { method: 'POST', headers: header(bob), body: JSON.stringify({ ...payload, memberId: 'bob' }) });
    assert.equal(response.status, 201); await response.json();
    assert.equal((await (await fetch(f.base + '/classes')).json())[0].remaining, 0);
  });
  test(`${mode}: expiry during a real partial POST body is rechecked before mutation`, { timeout: 10000 }, async t => {
    let now = 99, observed;
    const admitted = new Promise(resolve => observed = resolve);
    const f = await fixture(t, () => { observed(); return now; });
    let req;
    const completed = new Promise((resolve, reject) => {
      req = httpRequest(f.base + '/bookings', { method: 'POST', headers: header(alice) }, response => {
        let text = ''; response.setEncoding('utf8'); response.on('data', chunk => text += chunk);
        response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(text) }));
      });
      req.on('error', reject); req.setTimeout(5000, () => req.destroy(new Error('synthetic upload timeout')));
      req.write('{"classId":"strength-101",');
    });
    t.after(() => req.destroy());
    await admitted;
    now = 100; req.end('"memberId":"alice"}');
    const response = await completed;
    assert.deepEqual(response, { status: 401, body: { error: 'Authentication required' } });
    assert.equal((await (await fetch(f.base + '/classes')).json())[0].remaining, 2);
  });
}

test('invalid CLI expiry fails before database creation without echoing credentials', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gymflex-expiry-startup-'));
  try {
    const database = join(directory, 'absent.sqlite');
    const credentials = [{ memberId: 'alice', token: alice, expiresAt: 'private-expiry-marker' }];
    const r = spawnSync(process.execPath, ['src/server.mjs'], { cwd: new URL('../', import.meta.url), encoding: 'utf8', timeout: 5000,
      env: { ...process.env, PORT: '0', GYMFLEX_DB: database, GYMFLEX_MEMBERS: JSON.stringify(credentials) } });
    assert.notEqual(r.status, 0); assert.equal(r.stdout, '');
    assert.equal(r.stderr.includes(alice), false); assert.equal(r.stderr.includes('private-expiry-marker'), false);
    await assert.rejects(access(database), { code: 'ENOENT' });
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('expiry walkthrough runs from another directory and matches saved output', async () => {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/demo-expiry.mjs', import.meta.url))],
    { cwd: tmpdir(), encoding: 'utf8', timeout: 15000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, await readFile(new URL('../examples/expiry-demo-output.json', import.meta.url), 'utf8'));
  assert.equal(r.stdout.includes(alice), false); assert.equal(r.stdout.includes(bob), false);
});
