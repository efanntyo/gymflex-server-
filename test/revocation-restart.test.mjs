import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
const script = new URL('../scripts/demo-revocation-restart.mjs', import.meta.url);

test('real two-process revocation reset walkthrough is portable and complete', () => {
  const run = spawnSync(process.execPath, [fileURLToPath(script)], { cwd: tmpdir(), encoding: 'utf8', timeout: 20000 });
  assert.equal(run.status, 0, run.stderr);
  return readFile(new URL('../examples/revocation-restart-demo-output.json', import.meta.url), 'utf8').then(expected => {
    assert.equal(run.stdout, expected);
    assert.equal(run.stdout.includes('synthetic-restart-token-0000000000000000'), false);
  });
});

test('walkthrough ignores inherited server credentials/database and removes its temporary state', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'revoke-env-test-'));
  try {
    const sentinel = join(directory, 'keep.sqlite'); await writeFile(sentinel, 'synthetic retained bytes');
    const run = spawnSync(process.execPath, [fileURLToPath(script)], { cwd: directory, encoding: 'utf8', timeout: 20000,
      env: { ...process.env, PORT: 'not-a-port', GYMFLEX_DB: sentinel, GYMFLEX_MEMBERS: 'synthetic-invalid-json' } });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(await readFile(sentinel, 'utf8'), 'synthetic retained bytes');
    assert.equal(JSON.parse(run.stdout).temporary_database_removed, true);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('disabled revocation or startup failure cannot print walkthrough success', async () => {
  for (const mode of ['disabled', 'startup']) {
    const directory = await mkdtemp(join(tmpdir(), 'revoke-failure-test-'));
    try {
      for (const name of ['src', 'scripts']) await cp(join(root, name), join(directory, name), { recursive: true });
      const fixture = join(directory, 'scripts/fixtures/revocation-process.mjs');
      let code = await readFile(fixture, 'utf8');
      code = mode === 'disabled' ? code.replace('app.revokeMemberCredential(token)', 'false') : "throw new Error('synthetic startup failure');";
      await writeFile(fixture, code);
      const run = spawnSync(process.execPath, [join(directory, 'scripts/demo-revocation-restart.mjs')],
        { cwd: directory, encoding: 'utf8', timeout: 20000 });
      assert.notEqual(run.status, 0); assert.equal(run.stdout, '');
      assert.equal(run.stderr.includes('synthetic-restart-token-0000000000000000'), false);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
});
