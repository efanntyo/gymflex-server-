import assert from 'node:assert/strict';
import { test } from 'node:test';
import { request } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/server.mjs';
import { createSqliteStore } from '../src/sqlite-store.mts';

async function fixture(t, mode) {
  const directory = await mkdtemp(join(tmpdir(), 'gym-target-'));
  const store = mode === 'sqlite' ? createSqliteStore(join(directory, 'bookings.db')) : undefined;
  const server = createServer({ store });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store?.close();
    await rm(directory, { recursive: true, force: true });
  });
  return server.address().port;
}

function call(port, path) {
  // Supply the literal request target; do not let URL construction reject it client-side.
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: 'GET', agent: false }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], text }));
      res.on('error', reject);
    });
    req.setTimeout(3000, () => req.destroy(new Error('request timed out')));
    req.on('error', reject);
    req.end();
  });
}

for (const mode of ['memory', 'sqlite']) {
  test(`${mode}: malformed request targets return generic 400 JSON and leave service usable`, async t => {
    const port = await fixture(t, mode);
    for (const path of ['http://[?marker=private-marker', 'http://[invalid]/bookings?marker=private-marker']) {
      const result = await call(port, path);
      assert.equal(result.status, 400);
      assert.match(result.type, /^application\/json/);
      assert.deepEqual(JSON.parse(result.text), { error: 'Invalid request target' });
      assert.equal(result.text.includes('private-marker'), false);
    }
    const health = await call(port, '/health');
    assert.equal(health.status, 200);
    assert.deepEqual(JSON.parse(health.text), { status: 'ok', mode: 'synthetic-demo' });
    const classes = await call(port, '/classes');
    assert.equal(JSON.parse(classes.text)[0].remaining, 2);
  });

  test(`${mode}: valid absolute-form routes and literal or encoded query brackets retain behavior`, async t => {
    const port = await fixture(t, mode);
    for (const path of ['http://localhost/health', '/health?value=[', '/health?value=%5B']) {
      const result = await call(port, path);
      assert.equal(result.status, 200);
      assert.deepEqual(JSON.parse(result.text), { status: 'ok', mode: 'synthetic-demo' });
    }
  });
}
