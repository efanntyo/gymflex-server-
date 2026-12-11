import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const script = join(root, 'scripts/demo-expiry-restart.mjs');
const tokens = ['synthetic-original-token-000000000000000', 'synthetic-replacement-token-000000000000'];
function run(target, cwd, environment = {}) {
  return spawnSync(process.execPath, [target], { cwd, encoding: 'utf8', timeout: 20000,
    env: { ...process.env, ...environment } });
}
async function copyRuntime(directory) {
  for (const name of ['package.json', 'scripts/demo-expiry-restart.mjs', 'src/server.mjs', 'src/server.mts',
    'src/sqlite-store.mjs', 'src/sqlite-store.mts', 'src/auth.mts', 'src/contracts.ts']) {
    const destination = join(directory, name);
    await mkdir(join(destination, '..'), { recursive: true });
    await copyFile(join(root, name), destination);
  }
  return join(directory, 'scripts/demo-expiry-restart.mjs');
}

test('real three-process reprovisioning demo is portable and isolates inherited config/files', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gymflex-reprovision-test-'));
  try {
    const untouched = join(directory, 'user-input.sqlite');
    const marker = 'synthetic unrelated file must remain unchanged';
    await writeFile(untouched, marker);
    const r = run(script, directory, { GYMFLEX_DB: untouched, GYMFLEX_MEMBERS: 'synthetic-invalid-inherited-json', PORT: 'not-a-port' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, await readFile(join(root, 'examples/expiry-restart-demo-output.json'), 'utf8'));
    assert.equal(await readFile(untouched, 'utf8'), marker);
    const report = JSON.parse(r.stdout);
    assert.equal(report.server_starts, 3); assert.equal(report.temporary_database_removed, true);
    assert.deepEqual(report.http_statuses, [201, 401, 401, 401, 200]);
    for (const token of tokens) assert.equal((r.stdout + r.stderr).includes(token), false);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('demo detects disabled expiry rather than reporting false success', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gymflex-expiry-control-'));
  try {
    const target = await copyRuntime(directory), auth = join(directory, 'src/auth.mts');
    const original = await readFile(auth, 'utf8');
    const changed = original.replace('instant < entry.expiresAt', 'true');
    assert.notEqual(changed, original); await writeFile(auth, changed);
    const r = run(target, tmpdir());
    assert.notEqual(r.status, 0); assert.equal(r.stdout, '');
    assert.equal(r.stderr.includes('CLI startup timed out'), false);
    for (const token of tokens) assert.equal(r.stderr.includes(token), false);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('invalid child startup fails with no success output or credential diagnostics', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gymflex-startup-control-'));
  try {
    const target = await copyRuntime(directory);
    const original = await readFile(target, 'utf8');
    const changed = original.replace('GYMFLEX_MEMBERS: JSON.stringify(credentials)', "GYMFLEX_MEMBERS: 'synthetic-invalid-json'");
    assert.notEqual(changed, original); await writeFile(target, changed);
    const r = run(target, tmpdir());
    assert.notEqual(r.status, 0); assert.equal(r.stdout, '');
    assert.match(r.stderr, /CLI exited before readiness/);
    for (const token of [...tokens, 'synthetic-invalid-json']) assert.equal(r.stderr.includes(token), false);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
