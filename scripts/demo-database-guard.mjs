// Synthetic setup-boundary walkthrough; all files live in an owned temporary directory.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, access, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await mkdtemp(join(tmpdir(), 'gymflex-guard-demo-'));
let current;
async function stop(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  const force = setTimeout(() => child.kill('SIGKILL'), 5000);
  try { child.kill('SIGTERM'); await exited; }
  finally { clearTimeout(force); }
}

async function start(database) {
  const environment = { ...process.env, PORT: '0', GYMFLEX_DB: database };
  delete environment.GYMFLEX_MEMBERS; // This isolated persistence walkthrough uses open demo mode.
  const child = spawn(process.execPath, ['src/server.mjs'], {
    cwd: root, env: environment,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  current = child; // Track immediately so startup failure also reaches cleanup.
  return new Promise((resolve, reject) => {
    let output = '', errors = '';
    const timeout = setTimeout(() => finish(new Error(`SQLite demo startup timed out: ${errors}`)), 10000);
    const onError = error => finish(error);
    const onExit = code => finish(new Error(`SQLite demo exited before readiness (${code}): ${errors}`));
    const onData = chunk => {
      output += chunk;
      const address = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (address) finish(null, address[0]);
    };
    function finish(error, address) {
      clearTimeout(timeout);
      child.off('error', onError);
      child.off('exit', onExit);
      child.stdout.off('data', onData);
      if (error) reject(error); else resolve({ child, address });
    }
    child.once('error', onError);
    child.once('exit', onExit);
    child.stdout.on('data', onData);
    child.stderr.on('data', chunk => { errors = (errors + chunk).slice(-4096); });
  });
}

const rejected = [];
let summary;
try {
  for (const version of [-1, -2147483648, 0, 2]) {
    const database = join(directory, `rejected-${version}.sqlite`);
    const setup = new DatabaseSync(database);
    setup.exec(`CREATE TABLE notes(value TEXT); INSERT INTO notes VALUES ('synthetic retained note'); PRAGMA user_version = ${version}`);
    const schema = setup.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY name').all();
    setup.close();
    const bytes = await readFile(database);
    const env = { ...process.env, PORT: '0', GYMFLEX_DB: database };
    delete env.GYMFLEX_MEMBERS;
    const run = spawnSync(process.execPath, ['src/server.mjs'], { cwd: root, env, encoding: 'utf8', timeout: 3000 });
    assert.equal(run.error, undefined, 'Rejected startup must exit without timing out');
    assert.notEqual(run.status, 0); assert.equal(run.signal, null); assert.equal(run.stdout, '');
    assert.match(run.stderr, version < 0 ? /Negative database schema version/ : version === 0 ? /Unversioned database is not empty/ : /newer/);
    const inspect = new DatabaseSync(database);
    try {
      assert.equal(inspect.prepare('PRAGMA user_version').get().user_version, version);
      assert.deepEqual(inspect.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY name').all(), schema);
      assert.equal(inspect.prepare('SELECT value FROM notes').get().value, 'synthetic retained note');
      inspect.exec('BEGIN EXCLUSIVE; ROLLBACK;');
    } finally { inspect.close(); }
    assert.deepEqual(await readFile(database), bytes);
    rejected.push({ version, input_nonempty: true, startup_rejected: true, bytes_preserved: true, lock_released: true });
  }
  const database = join(directory, 'supported-empty.sqlite');
  const setup = new DatabaseSync(database); setup.exec('PRAGMA user_version = 0'); setup.close();
  const ready = await start(database);
  const health = await fetch(ready.address + '/health', { signal: AbortSignal.timeout(5000) });
  assert.equal(health.status, 200); assert.equal((await health.json()).status, 'ok');
  const classes = await fetch(ready.address + '/classes', { signal: AbortSignal.timeout(5000) });
  assert.equal(classes.status, 200); assert.equal((await classes.json())[0].remaining, 2);
  await stop(ready.child);
  const inspect = new DatabaseSync(database);
  try {
    assert.equal(inspect.prepare('PRAGMA user_version').get().user_version, 1);
    assert.equal(inspect.prepare('SELECT COUNT(*) AS n FROM bookings').get().n, 0);
    inspect.exec('BEGIN EXCLUSIVE; ROLLBACK;');
  } finally { inspect.close(); }
  summary = { synthetic: true, checks_passed: true, rejected,
    supported_empty_database: { input_version: 0, input_nonempty: false, health_status: 200, classes_status: 200, remaining: 2, initialized_version: 1 } };
} finally {
  try { await stop(current); }
  finally { await rm(directory, { recursive: true, force: true }); }
}
await assert.rejects(access(directory), { code: 'ENOENT' });
console.log(JSON.stringify({ ...summary, temporary_directory_removed: true }, null, 2));
