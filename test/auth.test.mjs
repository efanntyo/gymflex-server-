import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from '../src/server.mjs';
import { createSqliteStore } from '../src/sqlite-store.mjs';
import { createMemberAuthenticator, parseMemberCredentials } from '../src/auth.mts';

// Public synthetic credentials, never use these values outside the walkthrough.
const members = [{ memberId: 'alice', token: 'synthetic-alice-token-0000000000000000' },
  { memberId: 'bob', token: 'synthetic-bob-token-000000000000000000' }];
for (const mode of ['memory', 'sqlite']) {
  test(`${mode}: authenticated identity and cancellation ownership`, async t => {
    const directory = await mkdtemp(join(tmpdir(), 'gymflex-auth-'));
    const store = mode === 'sqlite' ? createSqliteStore(join(directory, 'demo.sqlite')) : undefined;
    const app = createServer({ store, members });
    await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
      await new Promise(resolve => app.close(resolve));
      store?.close(); await rm(directory, { recursive: true, force: true });
    });
    const base = `http://127.0.0.1:${app.address().port}`;
    const request = async (path, method, token, payload) => {
      const response = await fetch(base + path, { method, headers: {
        'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {})
      }, ...(payload ? { body: JSON.stringify(payload) } : {}) });
      return { status: response.status, challenge: response.headers.get('www-authenticate'), body: await response.json() };
    };
    const payload = { classId: 'strength-101', memberId: 'alice' };
    for (const token of [undefined, 'wrong-token-000000000000000000000000']) {
      const denied = await request('/bookings', 'POST', token, payload);
      assert.equal(denied.status, 401); assert.equal(denied.challenge, 'Bearer');
      assert.deepEqual(denied.body, { error: 'Authentication required' });
    }
    assert.equal((await request('/bookings', 'POST', members[1].token, payload)).status, 403);
    const booked = await request('/bookings', 'POST', members[0].token, payload);
    assert.equal(booked.status, 201); assert.equal(booked.body.memberId, 'alice');
    assert.equal((await request('/bookings', 'POST', members[0].token, payload)).status, 409);
    const path = `/bookings?id=${booked.body.id}`;
    assert.equal((await request(path, 'DELETE')).status, 401);
    const other = await request(path, 'DELETE', members[1].token);
    assert.equal(other.status, 404); assert.deepEqual(other.body, { error: 'Booking not found' });
    assert.equal((await (await fetch(base + '/classes')).json())[0].remaining, 1);
    assert.equal((await request(path, 'DELETE', members[0].token)).status, 200);
    assert.equal((await (await fetch(base + '/classes')).json())[0].remaining, 2);
    assert.equal((await request(path, 'DELETE', members[0].token)).status, 404);
  });
}

test('credentials fail closed and are detached from later caller mutations', () => {
  for (const input of [[], [members[0], members[0]], [{ memberId: 'x', token: 'short' }], [null]]) {
    assert.throws(() => createMemberAuthenticator(input));
  }
  assert.throws(() => parseMemberCredentials('not JSON'), /Invalid GYMFLEX_MEMBERS JSON/);
  assert.throws(() => parseMemberCredentials('{}'), /must be an array/);
  const credentials = structuredClone(members);
  const auth = createMemberAuthenticator(credentials);
  credentials[0].memberId = 'changed'; credentials[0].token = members[1].token;
  assert.equal(auth(`Bearer ${members[0].token}`), 'alice');
  for (const header of [undefined, '', `Basic ${members[0].token}`, `Bearer ${members[0].token} extra`]) {
    assert.throws(() => auth(header), { status: 401 });
  }
});

test('invalid CLI credentials fail before opening the database and never echo configuration', async () => {
  const { spawnSync } = await import('node:child_process');
  const { access } = await import('node:fs/promises');
  const directory = await mkdtemp(join(tmpdir(), 'gymflex-auth-startup-'));
  try {
    const database = join(directory, 'should-not-exist.sqlite');
    for (const value of ['private-marker-not-json', '[]']) {
      const result = spawnSync(process.execPath, ['src/server.mjs'], {
        cwd: new URL('../', import.meta.url), encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PORT: '0', GYMFLEX_DB: database, GYMFLEX_MEMBERS: value }
      });
      assert.notEqual(result.status, 0);
      assert.equal(result.stdout, '');
      assert.equal(result.stderr.includes('private-marker-not-json'), false);
      await assert.rejects(access(database), { code: 'ENOENT' });
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});
