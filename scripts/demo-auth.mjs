// Synthetic credentials are local to this self-check; stdout never includes tokens.
import assert from 'node:assert/strict';
import { createServer } from '../src/server.mjs';
const members = [{ memberId: 'alice', token: 'synthetic-alice-token-0000000000000000' },
  { memberId: 'bob', token: 'synthetic-bob-token-000000000000000000' }];
const server = createServer({ members });
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const base = `http://127.0.0.1:${server.address().port}`;
const request = async (path, method, token, data) => {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(5000),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}) });
  return { status: response.status, body: await response.json() };
};
try {
  const payload = { classId: 'strength-101', memberId: 'alice' };
  const missing = await request('/bookings', 'POST', undefined, payload);
  const spoof = await request('/bookings', 'POST', members[1].token, payload);
  const booked = await request('/bookings', 'POST', members[0].token, payload);
  const path = `/bookings?id=${booked.body.id}`;
  const forbiddenCancel = await request(path, 'DELETE', members[1].token);
  const ownedCancel = await request(path, 'DELETE', members[0].token);
  const statuses = [missing.status, spoof.status, booked.status, forbiddenCancel.status, ownedCancel.status];
  assert.deepEqual(statuses, [401, 403, 201, 404, 200]);
  const classes = await (await fetch(base + '/classes')).json();
  assert.equal(classes[0].remaining, 2);
  console.log(JSON.stringify({ synthetic: true, checks_passed: true,
    auth_mode: 'preprovisioned-member-tokens', http_statuses: statuses, final_remaining: 2 }, null, 2));
} finally { await new Promise(resolve => server.close(resolve)); }
