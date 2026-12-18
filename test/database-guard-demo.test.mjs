import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, cp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const script = join(root, 'scripts/demo-database-guard.mjs');

test('database guard walkthrough is portable and matches full saved output', async () => {
  const run = spawnSync(process.execPath, [script], { cwd: tmpdir(), encoding: 'utf8', timeout: 15000 });
  assert.equal(run.error, undefined); assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, await readFile(join(root, 'examples/database-guard-demo-output.json'), 'utf8'));
});

test('database guard walkthrough preserves inherited database and ignores inherited startup config', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'guard-inherited-'));
  try {
    const sentinel = join(dir, 'keep.sqlite'); await writeFile(sentinel, 'synthetic bytes to retain');
    const run = spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', timeout: 15000,
      env: { ...process.env, PORT: 'not-a-port', GYMFLEX_DB: sentinel, GYMFLEX_MEMBERS: 'synthetic-invalid-json' } });
    assert.equal(run.error, undefined); assert.equal(run.status, 0, run.stderr);
    assert.equal(await readFile(sentinel, 'utf8'), 'synthetic bytes to retain');
    assert.equal(JSON.parse(run.stdout).temporary_directory_removed, true);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('missing negative guard and broken startup cannot print walkthrough success', async () => {
  for (const mode of ['disabled', 'startup']) {
    const dir = await mkdtemp(join(tmpdir(), 'guard-failure-'));
    try {
      for (const name of ['src', 'scripts']) await cp(join(root, name), join(dir, name), { recursive: true });
      const path = join(dir, mode === 'disabled' ? 'src/sqlite-store.mts' : 'src/server.mjs');
      const original = await readFile(path, 'utf8');
      const line = "    if (version < 0) throw new Error('Negative database schema version is not supported');";
      if (mode === 'disabled') assert.ok(original.includes(line));
      await writeFile(path, mode === 'disabled' ? original.replace(line, '') : "throw new Error('synthetic startup failure');");
      const run = spawnSync(process.execPath, [join(dir, 'scripts/demo-database-guard.mjs')],
        { cwd: dir, encoding: 'utf8', timeout: 15000 });
      assert.equal(run.error, undefined, run.stderr); assert.notEqual(run.status, 0); assert.equal(run.stdout, '');
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
});
