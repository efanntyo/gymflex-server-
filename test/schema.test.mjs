import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSqliteStore } from '../src/sqlite-store.mjs';

for (const table of ['notes', 'sqliteXnotes']) {
  const version = 0;
  test(`unversioned ${table}: reject database without altering contents`, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gymflex-schema-'));
    const path = join(directory, 'unrelated.sqlite');
    let store;
    try {
      const setup = new DatabaseSync(path);
      setup.exec(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, value TEXT);
        INSERT INTO ${table} VALUES (1, 'synthetic preserved note'); PRAGMA user_version = ${version};`);
      const before = setup.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY name').all();
      setup.close();
      assert.throws(() => { store = createSqliteStore(path); },
        /Unversioned database is not empty/);
      const inspect = new DatabaseSync(path);
      try {
        assert.equal(inspect.prepare('PRAGMA user_version').get().user_version, version);
        assert.deepEqual(inspect.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY name').all(), before);
        assert.equal(inspect.prepare(`SELECT value FROM ${table}`).get().value, 'synthetic preserved note');
        // A rejected startup must release its transaction/connection.
        inspect.exec('BEGIN EXCLUSIVE; ROLLBACK;');
      } finally { inspect.close(); }
    } finally {
      store?.close(); await rm(directory, { recursive: true, force: true });
    }
  });
}
