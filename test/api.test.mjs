import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.mjs';

async function fixture(t) {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, init) => fetch(base + path, init);
}
const book = memberId => ({ method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ classId: 'strength-101', memberId }) });

test('concurrent bookings never exceed capacity', async t => {
  const request = await fixture(t);
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => request('/bookings', book(`m${i}`))));
  assert.equal(results.filter(r => r.status === 201).length, 2);
  assert.equal(results.filter(r => r.status === 409).length, 10);
});
test('duplicate booking rejected; cancellation releases capacity', async t => {
  const request = await fixture(t);
  const first = await (await request('/bookings', book('m1'))).json();
  assert.equal((await request('/bookings', book('m1'))).status, 409);
  assert.equal((await request(`/bookings?id=${first.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await request('/bookings', book('m1'))).status, 201);
});
test('malformed, null and oversized payloads are rejected', async t => {
  const request = await fixture(t);
  for (const payload of ['{', 'null', '[]', '{"memberId":"","classId":"strength-101"}']) {
    assert.equal((await request('/bookings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: payload })).status, 400);
  }
  assert.equal((await request('/bookings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(20000) })).status, 413);
});
test('unsupported content types and unknown routes are rejected', async t => {
  const request = await fixture(t);
  assert.equal((await request('/bookings', { method: 'POST', body: '{}' })).status, 415);
  assert.equal((await request('/missing')).status, 404);
  assert.equal((await request('/health')).status, 200);
});


test('non-busy store failures stay generic 500 without retry advice', async t => {
  const server = createServer({ store: { listClasses() {
    throw Object.assign(new Error('private diagnostic'), { code: 'ERR_SQLITE_ERROR', errcode: 19 });
  } } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/classes`);
  assert.equal(response.status, 500);
  assert.equal(response.headers.get('retry-after'), null);
  assert.deepEqual(await response.json(), { error: 'Internal error' });
});
