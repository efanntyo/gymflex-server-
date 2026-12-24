# Dedicated SQLite database setup

Use a new dedicated file for this synthetic lab:

```bash
GYMFLEX_DB=./bookings.sqlite npm start
```

## 24 December — managed schema-1 compatibility

Schema version 1 now requires this lab's managed layout before startup succeeds. Under the same `BEGIN IMMEDIATE` lock, the store reads non-internal `sqlite_schema` objects and requires exactly the original `classes` and `bookings` table definitions, including column names/types, primary keys, capacity check, foreign key and class/member uniqueness. SQLite's internally generated indexes are excluded. Unexpected tables, explicit indexes, triggers or views are rejected. This is intentionally conservative: it compares stored DDL after collapsing whitespace; it does not prove SQL equivalence. Quoting/case/comment/constraint rewrites or hand-added indexes can be rejected even if they appear equivalent. Do not modify the marker or drop objects to bypass rejection; keep the file and choose a separate compatible demo path.

Failure text:

```text
Database schema 1 does not match this demo; keep the file and use a dedicated compatible database
```

An existing compatible schema-1 file now reopens without table creation, seed insertion or version assignment. Custom synthetic classes/bookings remain, and a deliberately removed default class is not recreated. Initialization and the default synthetic class are reserved for an empty version-0 database. The schema number remains 1: no migration, automatic import or repair is implemented. Files created by the earlier published lab retain compatible DDL, including SQLite's removal of `IF NOT EXISTS` from stored definitions.

Run the focused acceptance/preservation checks:

```bash
node --test test/version-one-schema.test.mjs
```

Five methods cover ten missing/altered-layout fixtures, three unmanaged-object fixtures, legacy data/ownership/capacity behavior, real CLI rejection before listening, whitespace compatibility and a custom-only class list. Rejected files retain exact bytes/schema/version; a new connection immediately obtains an exclusive transaction. A compatible reopen also preserves bytes. Fixtures are isolated synthetic files and removed afterward. Existing two-process booking, authentication, contention and restart controls remain in `npm test`.

The first four new contract checks failed on the baseline: two accepted incompatible layouts, compatible reopening changed the SQLite file header, and the incompatible CLI kept listening until its test deadline. That timeout was a failure, not successful rejection. These checks strengthen a previously documented trust assumption; they do not establish an engine defect or a previously promised full schema validator. One malformed-column test fixture was corrected before final validation so its own DDL was valid SQL.

Actual Node 24.24.0 validation: locked `npm ci`, strict `npm run typecheck`, **59 runtime tests** and all **nine existing walkthroughs** passed. Eight saved complete walkthrough outputs match byte-for-byte; the original memory demo passes its own assertions. No HTTP endpoint, token lifecycle, schema version, dependency, license or upstream route-map notice changes.

Limits: this is a layout gate, not `integrity_check`, row validation, capacity reconciliation, provenance/authentication or protection against hostile SQL writers. A compatible DDL can still contain invalid rows inserted with disabled constraints. Existing synchronous initialization locking/busy behavior remains. Keep synthetic local data only. See [SQLite's schema table](https://www.sqlite.org/schematab.html) and [application-defined version marker](https://www.sqlite.org/pragma.html#pragma_user_version), checked 24 December 2026.

PowerShell: `$env:GYMFLEX_DB="./bookings.sqlite"; npm start`. Node 24 is required; no database server or runtime npm dependency is needed. For an isolated self-checking walkthrough with automatic cleanup, use `npm run demo:sqlite`.

## Startup acceptance boundary

The store opens SQLite, enables its busy timeout/foreign keys, and takes `BEGIN IMMEDIATE` before reading the schema version and initializing tables. An empty version-0 database can become schema 1. A nonempty unversioned database is rejected with `Unversioned database is not empty; use a dedicated new demo database`. No demo tables are created and its version/rows are retained. Closing the rejected connection releases the transaction. Negative markers and versions newer than 1 are also rejected; existing schema-1 demos can still reopen.

Before this fix, `CREATE TABLE IF NOT EXISTS` and setting `user_version = 1` could silently add demo tables to an unrelated version-0 file. The regression creates a temporary `notes` table with a synthetic row and verifies startup rejection, unchanged schema/version/row, and immediate acquisition of an exclusive transaction afterward. A second name, `sqliteXnotes`, verifies that only the literal reserved `sqlite_` prefix is ignored; SQL LIKE's underscore wildcard would incorrectly ignore this user table. Existing tests cover newer versions, empty initialization, restart persistence and two-process capacity.

Run `node --test test/schema.test.mjs` for these focused checks, or `npm run typecheck && npm test` for the complete suite. At the 3 December increment, Node 24.22.3 passed 16 runtime tests, strict typecheck and three demo commands. The nonempty version-0 regression failed with a missing expected exception before the fix.

If startup rejects your path, keep that file and select a different new demo path. Do not relabel it with a PRAGMA or delete its tables to bypass the check. There is no automatic import, legacy-data adoption or migration beyond version 1. The 24 December increment below adds a managed-layout check for schema 1; it is still not a database-integrity validator. Use synthetic data only.

## Negative version marker — 18 December 2026

The application now rejects `user_version < 0` with `Negative database schema version is not supported`, before any table creation or version assignment and under the same initialization writer lock. This closes a reproduced gap in the earlier guard: a nonempty database marked `-1` was accepted, gained `classes`/`bookings` tables and was relabeled `1`. The original `notes` row remained, but adding tables and overwriting its version was already an unwanted change. This is a Gymflex validation defect, not a SQLite engine defect.

[SQLite's primary PRAGMA documentation](https://www.sqlite.org/pragma.html#pragma_user_version), checked 18 December, explains that `user_version` is reserved for application use; SQLite does not assign the application's version meaning. At the 18 December increment, Gymflex accepted an empty version-0 file and trusted a version-1 marker; the 24 December layout check below tightens the latter boundary. It rejects negative/newer markers and nonempty unversioned files. This is still not a full version-1 schema or integrity validator.

Run the new preservation and real-startup controls:

```bash
node --test test/negative-schema.test.mjs
```

Two regression cases (`-1` and `-2147483648`) failed with missing expected exceptions on the old implementation. With the fix, each retains exact database bytes, schema, version and synthetic rows, and releases the initialization lock. A third test runs the actual CLI against an otherwise empty negative-version file, verifies nonzero exit without listening, and checks byte preservation and lock release. All fixtures are temporary and cleaned up.

On Node 24.24.0, locked dependency installation, strict typecheck, all **39 runtime tests** and all **seven existing walkthroughs** passed; six walkthrough summaries exactly matched their saved JSON and the original memory demo passed its own assertions. No schema migration, token lifecycle change or new walkthrough is claimed. Keep rejected files intact and use a different dedicated path; do not change their PRAGMA marker to bypass the guard.

## One-command acceptance walkthrough — 18 December evening

```bash
npm run demo:database-guard
```

Node 24, no dependency installation or manually started server required. The command uses only bundled modules and creates its own temporary directory. It ignores inherited `GYMFLEX_DB`, `GYMFLEX_MEMBERS` and `PORT`; no existing user database is opened. Absolute invocation (`node /path/to/gymflex-api-lab/scripts/demo-database-guard.mjs`) also works from another directory.

Four nonempty synthetic files carry markers `-1`, `-2147483648`, `0` and `2`. For each, the actual server CLI must exit nonzero before listening, preserve exact bytes/schema/version/rows and release its initialization lock. The script then starts the real CLI with a separate **empty version-0** file, checks `/health` and `/classes` return 200 with two remaining slots, stops the process and verifies initialization to version 1 with zero bookings. This positive control shows that rejection is selective; version 0 alone is not a reason to reject an empty file.

[Complete expected output](../examples/database-guard-demo-output.json) includes the input-empty/nonempty distinction and `temporary_directory_removed: true`. The script removes only its generated directory after stopping its owned process; rejected fixtures are checked before that cleanup. Success is printed only after all assertions and cleanup pass. Startup, requests and shutdown are bounded; timing values are not performance measurements.

The current suite has **42 runtime tests and eight walkthroughs**. Three new methods cover portable complete output, retention of an inherited sentinel database under invalid inherited configuration, and copied-runtime failure controls with the negative guard removed or startup broken. The server/store/schema/auth source and all seven previous walkthrough outputs remain unchanged by this evening increment. This demonstrates the existing setup boundary; it does not add migrations, a complete schema validator or a new credential lifecycle.
