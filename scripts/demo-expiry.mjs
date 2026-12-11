// Deterministic synthetic clock; no waiting or live credential service.
import assert from 'node:assert/strict';
import { mkdtemp, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/server.mjs';
import { createSqliteStore } from '../src/sqlite-store.mjs';
const directory = await mkdtemp(join(tmpdir(), 'gymflex-expiry-'));
const scenarios = [];
try {
  for (const mode of ['memory', 'sqlite']) {
    let now = 1_700_000_000_000;
    const expiresAt = now + 1000;
    const members = [{ memberId: 'alice', token: 'synthetic-alice-token-0000000000000000', expiresAt },
      { memberId: 'bob', token: 'synthetic-bob-token-000000000000000000' }];
    const store = mode === 'sqlite' ? createSqliteStore(join(directory, 'demo.sqlite')) : undefined;
    const server = createServer({ store, members, credentialClock: () => now });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const request = async (path, method, token, payload) => {
      const response = await fetch(base + path, { method, signal: AbortSignal.timeout(5000),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(payload ? { body: JSON.stringify(payload) } : {}) });
      return { status: response.status, challenge: response.headers.get('www-authenticate'), body: await response.json() };
    };
    try {
      const booked = await request('/bookings', 'POST', members[0].token, { classId: 'strength-101', memberId: 'alice' });
      assert.equal(booked.status, 201);
      now = expiresAt;
      const path = `/bookings?id=${booked.body.id}`;
      const expiredCancel = await request(path, 'DELETE', members[0].token);
      const foreignCancel = await request(path, 'DELETE', members[1].token);
      const expiredPost = await request('/bookings', 'POST', members[0].token, { classId: 'strength-101', memberId: 'alice' });
      const permanent = await request('/bookings', 'POST', members[1].token, { classId: 'strength-101', memberId: 'bob' });
      const cancelled = await request(`/bookings?id=${permanent.body.id}`, 'DELETE', members[1].token);
      const statuses = [booked.status, expiredCancel.status, foreignCancel.status, expiredPost.status, permanent.status, cancelled.status];
      assert.deepEqual(statuses, [201, 401, 404, 401, 201, 200]);
      assert.equal(expiredCancel.challenge, 'Bearer');
      assert.deepEqual(expiredCancel.body, { error: 'Authentication required' });
      const classes = await (await fetch(base + '/classes')).json();
      assert.equal(classes[0].remaining, 1); // Expiry does not cancel Alice's booking.
      scenarios.push({ mode, http_statuses: statuses, expired_owner_booking_retained: true, final_remaining: 1 });
    } finally { await new Promise(resolve => server.close(resolve)); store?.close(); }
  }
} finally { await rm(directory, { recursive: true, force: true }); }
await assert.rejects(access(directory), { code: 'ENOENT' });
console.log(JSON.stringify({ synthetic: true, checks_passed: true, expiry_boundary: 'now >= expiresAt',
  clock: 'deterministic synthetic milliseconds', scenarios, temporary_directory_removed: true }, null, 2));
