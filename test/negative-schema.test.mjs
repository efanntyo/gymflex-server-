import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createSqliteStore } from '../src/sqlite-store.mjs';

for (const version of [-1, -2147483648]) {
  test(`negative schema ${version}: reject without relabeling or changing bytes`, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gymflex-negative-schema-'));
    const path = join(directory, 'unrelated.sqlite');
    let store;
    try {
      const setup = new DatabaseSync(path);
      setup.exec(`CREATE TABLE notes (id INTEGER PRIMARY KEY, value TEXT);
        INSERT INTO notes VALUES (1, 'synthetic retained note'); PRAGMA user_version = ${version};`);
      const schema = setup.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY name').all();
      setup.close();
      const bytes = await readFile(path);
      assert.throws(() => { store = createSqliteStore(path); }, /Negative database schema version/);
      const inspect = new DatabaseSync(path);
      try {
        assert.equal(inspect.prepare('PRAGMA user_version').get().user_version, version);
        assert.deepEqual(inspect.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY name').all(), schema);
        assert.equal(inspect.prepare('SELECT value FROM notes').get().value, 'synthetic retained note');
        inspect.exec('BEGIN EXCLUSIVE; ROLLBACK;');
      } finally { inspect.close(); }
      assert.deepEqual(await readFile(path), bytes);
    } finally { store?.close(); await rm(directory, { recursive: true, force: true }); }
  });
}

test('CLI rejects a negative marker on an empty database before listening', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gymflex-negative-cli-'));
  const path = join(directory, 'empty.sqlite');
  try {
    const setup = new DatabaseSync(path);
    setup.exec('PRAGMA user_version = -1'); setup.close();
    const bytes = await readFile(path);
    const env = { ...process.env, PORT: '0', GYMFLEX_DB: path };
    delete env.GYMFLEX_MEMBERS;
    const result = spawnSync(process.execPath, ['src/server.mjs'], {
      cwd: new URL('../', import.meta.url), env, encoding: 'utf8', timeout: 5000
    });
    assert.equal(result.error, undefined, result.stderr);
    assert.notEqual(result.status, 0); assert.equal(result.signal, null);
    assert.equal(result.stdout, ''); assert.match(result.stderr, /Negative database schema version/);
    assert.deepEqual(await readFile(path), bytes);
    const inspect = new DatabaseSync(path);
    try {
      assert.equal(inspect.prepare('PRAGMA user_version').get().user_version, -1);
      assert.deepEqual(inspect.prepare("SELECT name FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'").all(), []);
      inspect.exec('BEGIN EXCLUSIVE; ROLLBACK;');
    } finally { inspect.close(); }
  } finally { await rm(directory, { recursive: true, force: true }); }
});
