import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, cp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const script = join(root, 'scripts/demo-utf8.mjs');

function run(path, cwd, env = process.env) {
  return spawnSync(process.execPath, [path], { cwd, env, encoding: 'utf8', timeout: 15000 });
}

test('UTF-8 walkthrough is portable and checks the complete saved result', async () => {
  const result = run(script, tmpdir());
  assert.equal(result.error, undefined); assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, await readFile(join(root, 'examples/utf8-demo-output.json'), 'utf8'));
});

test('UTF-8 walkthrough ignores inherited app config and preserves caller files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'utf8-inherited-'));
  try {
    const marker = join(dir, 'keep.sqlite'); await writeFile(marker, 'caller-owned database bytes');
    await writeFile(join(dir, 'demo-output.json'), 'caller-owned output');
    const result = run(script, dir, { ...process.env, GYMFLEX_DB: marker, PORT: 'invalid-port', GYMFLEX_MEMBERS: 'invalid-json' });
    assert.equal(result.error, undefined); assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, await readFile(join(root, 'examples/utf8-demo-output.json'), 'utf8'));
    assert.equal(await readFile(marker, 'utf8'), 'caller-owned database bytes');
    assert.equal(await readFile(join(dir, 'demo-output.json'), 'utf8'), 'caller-owned output');
    assert.deepEqual((await readdir(dir)).sort(), ['demo-output.json', 'keep.sqlite']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('permissive decoding, lost byte cap or failed Unicode lookup cannot print demo success', async () => {
  const controls = [
    ['{ fatal: true, ignoreBOM: true }', '{ fatal: false, ignoreBOM: true }'],
    ['if (size > 16384)', 'if (false && size > 16384)'],
    ["if (store) return [201, store.book(data.classId, data.memberId)];",
      "if (data.classId === '瑜伽') throw new HttpError(404, 'synthetic Unicode lookup failure');\n        if (store) return [201, store.book(data.classId, data.memberId)];"]
  ];
  for (const [before, after] of controls) {
    const dir = await mkdtemp(join(tmpdir(), 'utf8-demo-failure-'));
    try {
      for (const name of ['src', 'scripts']) await cp(join(root, name), join(dir, name), { recursive: true });
      const path = join(dir, 'src/server.mts'); const source = await readFile(path, 'utf8');
      assert.equal(source.split(before).length, 2);
      await writeFile(path, source.replace(before, after));
      const result = run(join(dir, 'scripts/demo-utf8.mjs'), dir);
      assert.equal(result.error, undefined, result.stderr); assert.notEqual(result.status, 0);
      assert.equal(result.stdout, ''); assert.match(result.stderr, /AssertionError/);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
});
