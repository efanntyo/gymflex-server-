# Gymflex API Lab

[![Tests](https://github.com/efanntyo/gymflex-server-/actions/workflows/tests.yml/badge.svg)](https://github.com/efanntyo/gymflex-server-/actions/workflows/tests.yml)

A runnable Node.js booking API demonstrating validation, capacity constraints and regression testing. New portfolio implementation using synthetic data; it does not contain historical client code.

## Try the complete workflow

Node.js 24 LTS and Git are required for the full test suite and SQLite workflow. No npm packages, database or external account are required.

```bash
git clone https://github.com/efanntyo/gymflex-server-.git gymflex-api-lab
cd gymflex-api-lab
npm run demo
```

The command starts its own localhost server, books two slots, checks duplicate/full-class errors, cancels a booking, fills the released slot, asserts the results and stops the server. It exits unsuccessfully if a check fails.

Expected summary: HTTP statuses `[201, 409, 201, 409, 200, 201]`, zero remaining slots and `checks_passed: true`. See [actual demo output](examples/demo-output.json).

For a persistent local session, run `npm start` and use the curl requests below. For regression coverage, run `npm test`.

## Run and test

Node.js 24 LTS; no npm packages required. Tested locally with Node 24.22.3.

```bash
npm test
npm start
```

```bash
curl http://127.0.0.1:3000/classes
curl -X POST http://127.0.0.1:3000/bookings -H 'Content-Type: application/json' -d '{"classId":"strength-101","memberId":"demo-1"}'
```

## Durable SQLite workflow

Use **Node.js 24 LTS** for this mode (`node:sqlite` is bundled; some Node releases print an experimental warning). The in-memory walkthrough above remains available on Node.js 22+.

```bash
GYMFLEX_DB=./bookings.sqlite npm start
# In another terminal:
curl -X POST http://127.0.0.1:3000/bookings -H 'Content-Type: application/json' -d '{"classId":"strength-101","memberId":"demo-1"}'
curl http://127.0.0.1:3000/classes
```

PowerShell: `$env:GYMFLEX_DB="./bookings.sqlite"; npm start`. Use a dedicated demo database path; the schema is initialized automatically. Restart with the same path: the booking remains and the class reports `remaining: 1`. The POST returns HTTP 201 with `{ "id": "<generated UUID>", "classId": "strength-101", "memberId": "demo-1" }`. Delete with `/bookings?id=<returned UUID>` to free the slot. Repeating that member's booking returns 409. SQLite database/journal files are ignored by Git.

Two local processes can share the same absolute database path; set `PORT=3001` for the second process. `npm test` creates a temporary database, issues 24 concurrent requests across two real server processes, checks exactly 2 successes and 22 conflicts, verifies cancellation across processes and deletes its temporary files. A separate test verifies persistence after reopening and rollback after duplicate/missing-class errors.

## API

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/health` | Demo health check |
| GET | `/classes` | Synthetic classes and remaining slots |
| POST | `/bookings` | Book with `classId` and `memberId`; 201 or validation/conflict error |
| DELETE | `/bookings?id=...` | Cancel a booking and release capacity |

## Design and verification

The route registry adapts [Express's recursive route-map example](THIRD_PARTY_NOTICES.md) to native Node HTTP. Tests exercise 12 simultaneous booking requests against 2 slots, duplicate prevention, cancellation, malformed JSON, null payloads, body limits and unsupported content types.

## Limits and next work

The default in-memory mode resets on restart and protects capacity within one process only. Optional SQLite mode persists bookings and uses `BEGIN IMMEDIATE` to serialize capacity checks and inserts across connections. Schema version 1 includes a foreign key and unique class/member constraint. This is a local single-file database workflow, not a distributed deployment. Synchronous database calls can block the event loop (busy timeout: 5 seconds); runtime SQLite busy errors return HTTP 503 with `Retry-After: 1` and `{ "error": "Database temporarily unavailable" }`. Other unexpected failures remain generic 500 responses. No authentication or ownership checks: keep both modes on localhost with synthetic data. Do not store client data. Next milestones: TypeScript, authentication/ownership checks and a tested database migration path beyond schema version 1.

See [contribution guidelines](CONTRIBUTING.md), [source notices](THIRD_PARTY_NOTICES.md) and [portfolio index](https://github.com/efanntyo/efanntyo/blob/main/docs/PROJECTS.md).


[Engineering decisions and contribution map](docs/ENGINEERING.md).

## Busy-database recovery check

`npm test` holds a real SQLite writer transaction while issuing booking and cancellation requests, then holds an exclusive lock during a class read. Each blocked operation returns 503 with retry advice. After releasing the lock, a booking succeeds and remaining capacity is correct. This regression failed with HTTP 500 before the fix.

The store factory accepts `createSqliteStore(path, { busyTimeoutMs: 10 })` for short deterministic contention tests; the default remains 5,000 ms and valid values are integer milliseconds from 0 to 60,000. This option is not a new environment variable. `Retry-After: 1` is advice to wait at least one second before another attempt, not a guarantee the lock has cleared. Automatic retries and idempotency keys are not implemented. Initialization errors still fail startup; they are not HTTP requests.
