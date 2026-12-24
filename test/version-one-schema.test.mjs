import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createSqliteStore } from '../src/sqlite-store.mjs';

// Independently retained legacy schema-1 fixture; do not import runtime DDL.
const classes = `CREATE TABLE classes (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity > 0)
);`;
const bookings = `CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  classId TEXT NOT NULL REFERENCES classes(id),
  memberId TEXT NOT NULL,
  UNIQUE(classId, memberId)
);`;
const mismatch = /Database schema 1 does not match this demo/;

async function preservedRejection(sql) {
  const directory = await mkdtemp(join(tmpdir(), 'gymflex-v1-'));
  const path = join(directory, 'synthetic.sqlite');
  let store;
  try {
    const setup = new DatabaseSync(path);
    setup.exec(sql + '; PRAGMA user_version = 1;');
    const schema = setup.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY name').all();
    setup.close();
    const bytes = await readFile(path);
    assert.throws(() => { store = createSqliteStore(path); }, mismatch);
    assert.deepEqual(await readFile(path), bytes);
    const inspect = new DatabaseSync(path);
    try {
      assert.equal(inspect.prepare('PRAGMA user_version').get().user_version, 1);
      assert.deepEqual(inspect.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY name').all(), schema);
      inspect.exec('PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE; ROLLBACK;');
    } finally { inspect.close(); }
    assert.deepEqual(await readFile(path), bytes);
  } finally { store?.close(); await rm(directory, { recursive: true, force: true }); }
}

test('schema 1 rejects absent/altered tables before repair or mutation', async () => {
  for (const sql of [
    '',
    "CREATE TABLE notes(value TEXT); INSERT INTO notes VALUES ('synthetic retained row')",
    classes,
    bookings,
    classes.replace('CHECK(capacity > 0)', '') + bookings,
    classes + bookings.replace('UNIQUE(classId, memberId)', 'UNIQUE(memberId)'),
    classes + bookings.replace(' REFERENCES classes(id)', ''),
    classes.replace('capacity INTEGER', 'capacity REAL') + bookings,
    classes + bookings.replaceAll('memberId', 'member'),
    classes.replace('\n);', '\n) STRICT;') + bookings
  ]) await preservedRejection(sql);
});

test('schema 1 rejects unmanaged tables/indexes/triggers without changing bytes', async () => {
  for (const extra of [
    "CREATE TABLE notes(value TEXT); INSERT INTO notes VALUES ('synthetic retained row')",
    'CREATE INDEX custom_booking_index ON bookings(memberId)',
    "CREATE TRIGGER custom_booking_trigger AFTER INSERT ON bookings BEGIN DELETE FROM bookings; END"
  ]) await preservedRejection(classes + bookings + extra);
});

test('legacy schema 1 reopens unchanged, retains custom rows and supports booking/cancellation', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gymflex-v1-valid-'));
  const path = join(directory, 'synthetic.sqlite');
  let store;
  try {
    const setup = new DatabaseSync(path);
    setup.exec(classes + bookings + `
      INSERT INTO classes VALUES ('strength-101', 'Retained synthetic title', 3);
      INSERT INTO classes VALUES ('custom-1', 'Custom synthetic class', 1);
      INSERT INTO bookings VALUES ('retained-id', 'strength-101', 'owner');
      PRAGMA user_version = 1;`);
    setup.close();
    const bytes = await readFile(path);
    store = createSqliteStore(path);
    assert.deepEqual(store.listClasses().map(x => [x.id, x.title, x.remaining]), [
      ['custom-1', 'Custom synthetic class', 1], ['strength-101', 'Retained synthetic title', 2]
    ]);
    store.close(); store = undefined;
    assert.deepEqual(await readFile(path), bytes);
    store = createSqliteStore(path);
    assert.equal(store.cancel('retained-id', 'other'), false);
    assert.equal(store.cancel('retained-id', 'owner'), true);
    assert.equal(store.book('custom-1', 'owner').classId, 'custom-1');
    assert.throws(() => store.book('custom-1', 'other'), { status: 409 });
  } finally { store?.close(); await rm(directory, { recursive: true, force: true }); }
});

test('actual CLI rejects incompatible schema 1 before listening and releases the lock', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gymflex-v1-cli-'));
  const path = join(directory, 'synthetic.sqlite');
  try {
    const setup = new DatabaseSync(path);
    setup.exec("CREATE TABLE notes(value TEXT); INSERT INTO notes VALUES ('retained'); PRAGMA user_version = 1");
    setup.close();
    const bytes = await readFile(path);
    const env = { ...process.env, PORT: '0', GYMFLEX_DB: path };
    delete env.GYMFLEX_MEMBERS;
    const result = spawnSync(process.execPath, ['src/server.mjs'], {
      cwd: new URL('../', import.meta.url), env, encoding: 'utf8', timeout: 5000
    });
    assert.equal(result.error, undefined, result.stderr);
    assert.notEqual(result.status, 0); assert.equal(result.signal, null);
    assert.equal(result.stdout, ''); assert.match(result.stderr, mismatch);
    assert.deepEqual(await readFile(path), bytes);
    const inspect = new DatabaseSync(path);
    try {
      assert.equal(inspect.prepare('SELECT value FROM notes').get().value, 'retained');
      inspect.exec('PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE; ROLLBACK;');
    } finally { inspect.close(); }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('compatible whitespace variants retain an intentionally absent seed class', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gymflex-v1-custom-'));
  const path = join(directory, 'synthetic.sqlite');
  let store;
  try {
    const setup = new DatabaseSync(path);
    setup.exec((classes + bookings).replaceAll('\n', '\n\t') + `
      INSERT INTO classes VALUES ('custom-only', 'Synthetic class', 1);
      PRAGMA user_version = 1;`);
    setup.close();
    const bytes = await readFile(path);
    store = createSqliteStore(path);
    assert.deepEqual(store.listClasses().map(x => x.id), ['custom-only']);
    store.close(); store = undefined;
    assert.deepEqual(await readFile(path), bytes);
  } finally { store?.close(); await rm(directory, { recursive: true, force: true }); }
});
