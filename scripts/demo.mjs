import assert from 'node:assert/strict';
import { createServer } from '../src/server.mjs';

const server = createServer();
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const base = `http://127.0.0.1:${server.address().port}`;
const request = async (path, init) => {
  const response = await fetch(base + path, { ...init, signal: AbortSignal.timeout(5000) });
  return { status: response.status, body: await response.json() };
};
const book = memberId => ({ method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ classId: 'strength-101', memberId }) });

try {
  const health = await request('/health');
  assert.equal(health.body.status, 'ok');
  const first = await request('/bookings', book('demo-1'));
  const duplicate = await request('/bookings', book('demo-1'));
  const second = await request('/bookings', book('demo-2'));
  const full = await request('/bookings', book('demo-3'));
  const cancelled = await request(`/bookings?id=${first.body.id}`, { method: 'DELETE' });
  const replacement = await request('/bookings', book('demo-3'));
  const classes = await request('/classes');
  const statuses = [first.status, duplicate.status, second.status, full.status,
                    cancelled.status, replacement.status];
  assert.deepEqual(statuses, [201, 409, 201, 409, 200, 201]);
  assert.equal(classes.body[0].remaining, 0);
  console.log(JSON.stringify({ synthetic: true, checks_passed: true,
    scenario: ['book', 'duplicate', 'second_booking', 'full_class', 'cancel', 'replacement'],
    http_statuses: statuses, remaining_slots: classes.body[0].remaining }, null, 2));
} finally {
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
