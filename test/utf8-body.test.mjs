import assert from 'node:assert/strict';
import { test } from 'node:test';
import { request } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from '../src/server.mjs';
import { createSqliteStore } from '../src/sqlite-store.mts';

async function fixture(t, mode, unicodeClass = false) {
  const directory = await mkdtemp(join(tmpdir(), 'gym-utf8-'));
  const path = join(directory, 'bookings.db');
  const store = mode === 'sqlite' ? createSqliteStore(path) : undefined;
  if (unicodeClass) {
    const db = new DatabaseSync(path);
    db.prepare('INSERT INTO classes VALUES (?, ?, ?)').run('瑜伽', 'Synthetic Unicode class', 2);
    db.close();
  }
  const server = createServer({ store });
  // Ack actual incoming data before sending another chunk; no delay/coalescing assumption.
  server.prependListener('request', req => req.on('data', () => server.emit('test:body-chunk')));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store?.close();
    await rm(directory, { recursive: true, force: true });
  });
  return server;
}

async function post(server, chunks) {
  let req;
  const answer = new Promise((resolve, reject) => {
    req = request({ host: '127.0.0.1', port: server.address().port, path: '/bookings',
      method: 'POST', agent: false, headers: { 'content-type': 'application/json',
        'transfer-encoding': 'chunked' } }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'],
        body: JSON.parse(text) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(3000, () => req.destroy(new Error('request timed out')));
  });
  for (const chunk of chunks) {
    const consumed = once(server, 'test:body-chunk');
    req.write(chunk);
    await consumed;
  }
  req.end();
  return answer;
}

async function classes(server) {
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port: server.address().port, path: '/classes', agent: false }, res => {
      let text = '';
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve(JSON.parse(text)));
    }).on('error', reject).end();
  });
}

for (const mode of ['memory', 'sqlite']) {
  test(`${mode}: invalid UTF-8 JSON bytes reject before booking mutation`, async t => {
    const server = await fixture(t, mode);
    for (const invalid of [Buffer.from([0xff]), Buffer.from([0xc3]), Buffer.from([0xc0, 0xaf]), Buffer.from([0xed, 0xa0, 0x80])]) {
      const bytes = Buffer.concat([Buffer.from('{"memberId":"bad-byte","classId":"strength-101","note":"'),
        invalid, Buffer.from('"}')]);
      const result = await post(server, [bytes]);
      assert.equal(result.status, 400);
      assert.match(result.type, /^application\/json/);
      assert.deepEqual(result.body, { error: 'Invalid JSON' });
      assert.equal((await classes(server))[0].remaining, 2);
    }
    const bom = await post(server, [Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('{"memberId":"bom","classId":"strength-101"}')])]);
    assert.equal(bom.status, 400);
    assert.deepEqual(bom.body, { error: 'Invalid JSON' });
    assert.equal((await classes(server))[0].remaining, 2);
    const control = await post(server, [Buffer.from('{"memberId":"valid","classId":"strength-101","note":"valid 瑜伽 😀 �"}')]);
    assert.equal(control.status, 201);
    assert.equal((await classes(server))[0].remaining, 1);
  });
}

test('SQLite: valid multibyte class ID is identical when split inside UTF-8 sequences', async t => {
  const server = await fixture(t, 'sqlite', true);
  const bytes = Buffer.from(JSON.stringify({ memberId: 'split', classId: '瑜伽' }));
  const offset = bytes.indexOf(Buffer.from('瑜伽'));
  const split = await post(server, [bytes.subarray(0, offset+1), bytes.subarray(offset+1, offset+4), bytes.subarray(offset+4)]);
  assert.equal(split.status, 201);
  assert.equal(split.body.classId, '瑜伽');
  const single = await post(server, [Buffer.from(JSON.stringify({ memberId: 'single', classId: '瑜伽' }))]);
  assert.equal(single.status, 201);
  assert.equal(single.body.classId, split.body.classId);
  assert.equal((await classes(server)).find(c => c.id === '瑜伽').remaining, 0);
});

for (const mode of ['memory', 'sqlite']) {
  test(`${mode}: UTF-8 body cap remains a byte cap at exactly 16384 bytes`, async t => {
    const server = await fixture(t, mode);
    function payload(size, member) {
      const prefix = Buffer.from(`{"memberId":"${member}","classId":"strength-101","note":"`);
      const tail = Buffer.from('"}');
      const count = size-prefix.length-tail.length;
      const padding = Buffer.from('é'.repeat(Math.floor(count/2))+'a'.repeat(count % 2));
      const result = Buffer.concat([prefix, padding, tail]);
      assert.equal(result.length, size);
      assert.ok(result.toString().length < size);
      return result;
    }
    const tooLarge = payload(16385, 'oversized');
    const rejected = await post(server, [tooLarge.subarray(0, 100), tooLarge.subarray(100)]);
    assert.equal(rejected.status, 413);
    assert.deepEqual(rejected.body, { error: 'Request body too large' });
    assert.equal((await classes(server))[0].remaining, 2);
    const exact = payload(16384, 'boundary');
    const accepted = await post(server, [exact.subarray(0, 99), exact.subarray(99)]);
    assert.equal(accepted.status, 201);
    assert.equal((await classes(server))[0].remaining, 1);
  });
}
