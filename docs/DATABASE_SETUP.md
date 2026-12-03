# Dedicated SQLite database setup

Use a new dedicated file for this synthetic lab:

```bash
GYMFLEX_DB=./bookings.sqlite npm start
```

PowerShell: `$env:GYMFLEX_DB="./bookings.sqlite"; npm start`. Node 24 is required; no database server or runtime npm dependency is needed. For an isolated self-checking walkthrough with automatic cleanup, use `npm run demo:sqlite`.

## Startup acceptance boundary

The store opens SQLite, enables its busy timeout/foreign keys, and takes `BEGIN IMMEDIATE` before reading the schema version and initializing tables. An empty version-0 database can become schema 1. A nonempty unversioned database is rejected with `Unversioned database is not empty; use a dedicated new demo database`. No demo tables are created and its version/rows are retained. Closing the rejected connection releases the transaction. Versions newer than 1 are also rejected; existing schema-1 demos can still reopen.

Before this fix, `CREATE TABLE IF NOT EXISTS` and setting `user_version = 1` could silently add demo tables to an unrelated version-0 file. The regression creates a temporary `notes` table with a synthetic row and verifies startup rejection, unchanged schema/version/row, and immediate acquisition of an exclusive transaction afterward. A second name, `sqliteXnotes`, verifies that only the literal reserved `sqlite_` prefix is ignored; SQL LIKE's underscore wildcard would incorrectly ignore this user table. Existing tests cover newer versions, empty initialization, restart persistence and two-process capacity.

Run `node --test test/schema.test.mjs` for these focused checks, or `npm run typecheck && npm test` for the complete suite. Verified on Node 24.22.3: 16 runtime tests, strict typecheck and all three demo commands. The nonempty version-0 regression failed with a missing expected exception before the fix.

If startup rejects your path, keep that file and select a different new demo path. Do not relabel it with a PRAGMA or delete its tables to bypass the check. There is no automatic import, legacy-data adoption or migration beyond version 1. A version-1 marker is still trusted; this guard is not a complete schema or database-integrity validator. Use synthetic data only.
