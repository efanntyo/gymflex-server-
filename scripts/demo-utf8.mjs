// Original synthetic real-HTTP walkthrough; no inherited app/database configuration is read.
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from '../src/server.mjs';
import { createSqliteStore } from '../src/sqlite-store.mts';

async function post(server, chunks) {
  let req;
  const answer = new Promise((resolve, reject) => {
    req = request({ host: '127.0.0.1', port: server.address().port, path: '/bookings', method: 'POST',
      agent: false, headers: { 'content-type': 'application/json', 'transfer-encoding': 'chunked' } }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => {
        try {
          assert.match(res.headers['content-type'], /^application\/json/);
          resolve({ status: res.statusCode, data: JSON.parse(text) });
        } catch (error) { reject(error); }
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(3000, () => req.destroy(new Error('UTF-8 walkthrough request timed out')));
  });
  const sent = (async () => {
    for (const chunk of chunks) {
      const received = once(server, 'demo:chunk', { signal: AbortSignal.timeout(3000) });
      req.write(chunk);
      await received;
    }
    req.end();
  })();
  const [, response] = await Promise.all([sent, answer]);
  return response;
}

function sizedBody(size) {
  const prefix = Buffer.from('{"memberId":"boundary","classId":"strength-101","note":"');
  const tail = Buffer.from('"}');
  const count = size-prefix.length-tail.length;
  const result = Buffer.concat([prefix, Buffer.from('é'.repeat(Math.floor(count/2))+'a'.repeat(count % 2)), tail]);
  assert.equal(result.length, size);
  assert.ok(result.toString().length < size);
  return result;
}

async function scenario(mode, directory) {
  let server, store;
  try {
    if (mode === 'sqlite') {
      const path = join(directory, 'synthetic.sqlite');
      store = createSqliteStore(path);
      const seed = new DatabaseSync(path);
      try { seed.prepare('INSERT INTO classes VALUES (?, ?, ?)').run('瑜伽', 'Synthetic Unicode class', 2); }
      finally { seed.close(); }
    }
    server = createServer({ store });
    // The next write waits for actual incoming data, rather than a timer or TCP coalescing guess.
    server.prependListener('request', req => req.on('data', () => server.emit('demo:chunk')));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:'+server.address().port;
    const health = await fetch(origin+'/health', { signal: AbortSignal.timeout(5000) });
    assert.equal(health.status, 200);
    assert.equal((await health.json()).status, 'ok');
    async function remaining(id = 'strength-101') {
      const response = await fetch(origin+'/classes', { signal: AbortSignal.timeout(5000) });
      assert.equal(response.status, 200);
      const result = (await response.json()).find(item => item.id === id);
      assert.ok(result);
      return result.remaining;
    }
    const statuses = [];
    for (const invalid of [[0xff], [0xc3], [0xc0, 0xaf], [0xed, 0xa0, 0x80]]) {
      const bytes = Buffer.concat([Buffer.from('{"memberId":"bad","classId":"strength-101","note":"'),
        Buffer.from(invalid), Buffer.from('"}')]);
      const response = await post(server, [bytes]);
      assert.equal(response.status, 400);
      assert.deepEqual(response.data, { error: 'Invalid JSON' });
      assert.equal(await remaining(), 2);
      statuses.push(response.status);
    }
    const bom = await post(server, [Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('{"memberId":"bom","classId":"strength-101"}')])]);
    assert.equal(bom.status, 400);
    assert.deepEqual(bom.data, { error: 'Invalid JSON' });
    assert.equal(await remaining(), 2);
    const large = sizedBody(16385);
    const rejected = await post(server, [large.subarray(0, 99), large.subarray(99)]);
    assert.equal(rejected.status, 413);
    assert.deepEqual(rejected.data, { error: 'Request body too large' });
    assert.equal(await remaining(), 2);
    const exact = sizedBody(16384);
    const accepted = await post(server, [exact.subarray(0, 99), exact.subarray(99)]);
    assert.equal(accepted.status, 201);
    assert.equal(accepted.data.classId, 'strength-101');
    assert.equal(accepted.data.memberId, 'boundary');
    assert.equal(await remaining(), 1);
    const unicode = await post(server, [Buffer.from(JSON.stringify({ memberId: 'unicode-note',
      classId: 'strength-101', note: 'valid 瑜伽 😀 �' }))]);
    assert.equal(unicode.status, 201);
    assert.equal(await remaining(), 0);
    const output = { mode, invalid_encoding: { statuses, bom_status: bom.status, remaining: 2 },
      byte_limit: { rejected_bytes: large.length, status: rejected.status, remaining: 2 },
      exact_limit: { bytes: exact.length, status: accepted.status, remaining: 1 },
      valid_unicode_note: { status: unicode.status, remaining: 0 } };
    if (mode === 'sqlite') {
      const bytes = Buffer.from(JSON.stringify({ memberId: 'split', classId: '瑜伽' }));
      const offset = bytes.indexOf(Buffer.from('瑜伽'));
      const split = await post(server, [bytes.subarray(0, offset+1), bytes.subarray(offset+1, offset+4), bytes.subarray(offset+4)]);
      assert.equal(split.status, 201);
      assert.equal(split.data.classId, '瑜伽');
      const single = await post(server, [Buffer.from(JSON.stringify({ memberId: 'single', classId: '瑜伽' }))]);
      assert.equal(single.status, 201);
      assert.equal(single.data.classId, split.data.classId);
      assert.equal(await remaining('瑜伽'), 0);
      output.unicode_class = { split_status: split.status, single_status: single.status, classId: split.data.classId, remaining: 0 };
    }
    return output;
  } finally {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    store?.close();
  }
}

const directory = await mkdtemp(join(tmpdir(), 'gymflex-utf8-demo-'));
let modes;
try { modes = [await scenario('memory', directory), await scenario('sqlite', directory)]; }
finally { await rm(directory, { recursive: true, force: true }); }
await assert.rejects(access(directory), { code: 'ENOENT' });
console.log(JSON.stringify({ synthetic: true, checks_passed: true, modes, temporary_directory_removed: true }, null, 2));
