# Gymflex API Lab

[![Tests](https://github.com/efanntyo/gymflex-server-/actions/workflows/tests.yml/badge.svg)](https://github.com/efanntyo/gymflex-server-/actions/workflows/tests.yml)

A runnable TypeScript/Node.js booking API demonstrating validation, capacity constraints and regression testing. New portfolio implementation using synthetic data; it does not contain historical client code.

## Try the complete workflow

Node.js 24 LTS and Git are required for the full test suite and SQLite workflow. Runtime uses bundled Node modules; no npm install, separate database server or external account is required for the demo.

```bash
git clone https://github.com/efanntyo/gymflex-server-.git gymflex-api-lab
cd gymflex-api-lab
npm run demo
```

The command starts its own localhost server, books two slots, checks duplicate/full-class errors, cancels a booking, fills the released slot, asserts the results and stops the server. It exits unsuccessfully if a check fails.

Expected summary: HTTP statuses `[201, 409, 201, 409, 200, 201]`, zero remaining slots and `checks_passed: true`. See [actual demo output](examples/demo-output.json).

For a persistent local session, run `npm start` and use the curl requests below. For regression coverage, run `npm test`.

## Run and test

Node.js 24 LTS. Runtime uses bundled modules; strict type checking uses the pinned development dependencies. Verified for this increment with Node 24.24.0.

```bash
npm ci
npm run typecheck
npm test
npm start
```

```bash
curl http://127.0.0.1:3000/classes
curl -X POST http://127.0.0.1:3000/bookings -H 'Content-Type: application/json' -d '{"classId":"strength-101","memberId":"demo-1"}'
```

## One-command SQLite restart demo

```bash
npm run demo:sqlite
```

Requires Node 24; no npm install or manually started server is needed. The command creates an isolated temporary SQLite file, starts a real localhost server process, books one slot, stops that process and starts another against the same file. It checks persistence, duplicate rejection, cancellation by the original booking ID and replacement booking, then stops the server and removes the temporary directory. Existing database files and `GYMFLEX_DB`/`PORT` values are not used by this walkthrough.

Expected statuses: `[201, 409, 200, 201]`; remaining slots after restart/cancellation: `1 / 2`; final remaining: `1`; `temporary_database_removed: true`. [Generated output](examples/sqlite-demo-output.json) · [Walkthrough design](docs/SQLITE_DEMO.md).

## Durable SQLite workflow

Use **Node.js 24 LTS** for this mode (`node:sqlite` is bundled; some Node releases print an experimental warning). Node.js 24 is the supported baseline for both memory and SQLite modes.

```bash
GYMFLEX_DB=./bookings.sqlite npm start
# In another terminal:
curl -X POST http://127.0.0.1:3000/bookings -H 'Content-Type: application/json' -d '{"classId":"strength-101","memberId":"demo-1"}'
curl http://127.0.0.1:3000/classes
```

PowerShell: `$env:GYMFLEX_DB="./bookings.sqlite"; npm start`. Use a dedicated demo database path; the schema is initialized automatically. Restart with the same path: the booking remains and the class reports `remaining: 1`. The POST returns HTTP 201 with `{ "id": "<generated UUID>", "classId": "strength-101", "memberId": "demo-1" }`. Delete with `/bookings?id=<returned UUID>` to free the slot. Repeating that member's booking returns 409. SQLite database/journal files are ignored by Git.

Two local processes can share the same absolute database path; set `PORT=3001` for the second process. `npm test` creates a temporary database, issues 24 concurrent requests across two real server processes, checks exactly 2 successes and 22 conflicts, verifies cancellation across processes and deletes its temporary files. A separate test verifies persistence after reopening and rollback after duplicate/missing-class errors.

Startup rejects negative markers, nonempty unversioned files and incompatible schema-1 layouts before adding tables or changing their version. Existing compatible schema-1 files reopen without DDL, reseeding or a version write. Use a dedicated path; [acceptance rules and preservation checks](docs/DATABASE_SETUP.md#24-december--managed-schema-1-compatibility) explain the deliberately strict layout boundary. No data-adoption or schema-upgrade migration is implemented.

## API

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/health` | Demo health check |
| GET | `/classes` | Synthetic classes and remaining slots |
| POST | `/bookings` | Book with `classId` and `memberId`; 201 or validation/conflict error |
| DELETE | `/bookings?id=...` | Cancel a booking and release capacity |

Malformed request targets rejected by the URL constructor now return generic 400 JSON. [Literal-target reproduction and exact scope](docs/REQUEST_TARGETS.md) cover memory/SQLite failures, valid absolute-form/query controls and continued health/capacity.

## Design and verification

The route registry adapts [Express's recursive route-map example](THIRD_PARTY_NOTICES.md) to native Node HTTP. Tests exercise 12 simultaneous booking requests against 2 slots, duplicate prevention, cancellation, malformed JSON, null payloads, body limits and unsupported content types.

## Limits and next work

The default in-memory mode resets on restart and protects capacity within one process only. Optional SQLite mode persists bookings and uses `BEGIN IMMEDIATE` to serialize capacity checks and inserts across connections. Schema version 1 includes a foreign key and unique class/member constraint. This is a local single-file database workflow, not a distributed deployment. Synchronous database calls can block the event loop (busy timeout: 5 seconds); runtime SQLite busy errors return HTTP 503 with `Retry-After: 1` and `{ "error": "Database temporarily unavailable" }`. Other unexpected failures remain generic 500 responses. Optional pre-provisioned member-token mode now protects booking creation and owner-only cancellation; see [authentication setup](docs/AUTH.md). Keep the local demos on localhost with synthetic data. Do not store client data. Optional per-token Unix-millisecond expiry now rejects expired requests and rechecks after POST body parsing; [expiry walkthrough and precise limits](docs/AUTH.md#optional-expiry-11-december-2026). Trusted embedders can now [replace a token locally](docs/ROTATION.md), retaining ownership and rejecting token reuse within the instance. Next milestones: durable/shared revocation and rotation, identity-provider integration and a tested database migration path beyond schema version 1.

See [contribution guidelines](CONTRIBUTING.md), [source notices](THIRD_PARTY_NOTICES.md) and [portfolio index](https://github.com/efanntyo/efanntyo/blob/main/docs/PROJECTS.md).


[Engineering decisions and contribution map](docs/ENGINEERING.md).

## Busy-database recovery check

`npm test` holds a real SQLite writer transaction while issuing booking and cancellation requests, then holds an exclusive lock during a class read. Each blocked operation returns 503 with retry advice. After releasing the lock, a booking succeeds and remaining capacity is correct. This regression failed with HTTP 500 before the fix.

The store factory accepts `createSqliteStore(path, { busyTimeoutMs: 10 })` for short deterministic contention tests; the default remains 5,000 ms and valid values are integer milliseconds from 0 to 60,000. This option is not a new environment variable. `Retry-After: 1` is advice to wait at least one second before another attempt, not a guarantee the lock has cleared. Automatic retries and idempotency keys are not implemented. Initialization errors still fail startup; they are not HTTP requests.

## TypeScript implementation

The HTTP and SQLite implementations live in `src/server.mts` and `src/sqlite-store.mts`, with shared `BookingStore`, booking, class and route contracts in `src/contracts.ts`. Node 24 executes the erasable TypeScript syntax directly. Existing `.mjs` entry points are compatibility wrappers, so `npm start`, `npm test` and `npm run demo` still use the same commands and endpoints.

`npm ci && npm run typecheck` uses TypeScript 5.9.3 and Node typings 24.10.1, pinned in the lockfile. Strict checking includes compile-only negative contract cases; an incorrect call or an unused expected-error directive fails CI. There is no generated `dist` artifact. Runtime tests exercise the typed implementations through their public wrappers, including the real two-process SQLite scenario.

Static types do not validate JSON requests or SQLite rows at runtime. Request validation remains explicit; the class-list adapter asserts the row shape of this demo's controlled schema. Tests and walkthrough scripts remain JavaScript. This is a TypeScript backend milestone, not a complete-app release. [Milestone notes](docs/MILESTONES.md).

## Try member authentication

Run `npm run demo:auth` for a self-checking missing-token/impersonation/ownership walkthrough. [Configuration, curl examples and implemented boundary](docs/AUTH.md) describe how GYMFLEX_MEMBERS enables the mode for memory or SQLite. The default memory and SQLite persistence demos remain isolated synthetic workflows. This milestone uses pre-provisioned bearer tokens, not a user-registration or token-issuance service.

Run `npm run demo:expiry` for deterministic synthetic-clock expiry checks on both memory and SQLite. The midday expiry increment passed 24 runtime tests/four walkthroughs; the current suite has 66 runtime tests, strict TypeScript checks and nine self-checking walkthroughs; expiry preserves existing bookings and never grants cancellation to another member.

Run `npm run demo:expiry-restart` for the [three-process CLI/manual-provisioning walkthrough](docs/REPROVISIONING.md). It preserves an existing SQLite booking while a configured token is expired, then verifies owner access after a credential replacement and complete server restart. This is manual provisioning, not an automatic rotation/revocation API.

Run `npm run demo:revocation` for the [trusted in-process revocation walkthrough](docs/REVOCATION.md). New checks reject revoked tokens, including during a partial POST; revocation state is instance-local and resets on restart.

Run `npm run demo:revocation-restart` for the [two-process boundary walkthrough](docs/REVOCATION_RESTART.md): SQLite bookings survive restart, but the same configured token becomes authorized again because revocation is not persisted.

## Verify database setup without touching existing files

Run `npm run demo:database-guard` for four rejected nonempty database markers and a real HTTP positive control using a separate empty version-0 file. The command checks exact file preservation and released locks, cleans its owned temporary directory and ignores inherited database/auth/port configuration. [Full output, acceptance boundary and failure controls](docs/DATABASE_SETUP.md#one-command-acceptance-walkthrough--18-december-evening). Node 24/bundled modules only; no package installation is needed for this walkthrough. The current suite has 66 runtime tests and nine walkthroughs.

The [UTF-8 body repair](docs/UTF8_BODY.md) now decodes bounded request bytes once, preserving valid multibyte class IDs across HTTP chunks and rejecting malformed UTF-8 before mutation. Run `node --test test/utf8-body.test.mjs` for five real-HTTP controls, including exact 16 KiB byte limits in memory/SQLite. Run `npm run demo:utf8` for the [isolated UTF-8 HTTP walkthrough](docs/UTF8_BODY.md#one-command-walkthrough): malformed-byte rejection, exact byte limits and split/single-chunk Unicode checks. The current suite has 66 tests and nine walkthroughs; the eight earlier outputs remain unchanged.
