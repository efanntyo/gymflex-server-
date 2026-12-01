# Engineering notes and contribution boundary

## Source and added behavior

| Layer | Origin | Added work in this portfolio |
| --- | --- | --- |
| Recursive route mapping | Adapted from the pinned MIT Express example in THIRD_PARTY_NOTICES.md | Native Node HTTP registry and asynchronous handlers |
| Booking workflow | New portfolio code | Capacity checking, duplicate rejection, cancellation and synthetic data |
| Persistence | New portfolio code using Node bundled SQLite | Version-1 schema, immediate transactions, unique member/class constraint, cross-process capacity and restart tests |
| Request handling | New portfolio code | Content-type/JSON/size validation and structured errors |
| Verification | New portfolio code | Concurrent capacity regression tests and a self-checking HTTP demo |

No Express runtime code is bundled; the route-map pattern is adapted with its license notice retained. These are new demonstrations, not reconstructed historical client deliverables.

## Decisions and trade-offs

- Native Node HTTP keeps setup dependency-free and exposes request/response behavior directly.
- Each demo starts an ephemeral localhost server, performs real HTTP requests, asserts the expected statuses and shuts down. No manually running server or fixed free port is required.
- Default memory mode serializes checks in one event loop. Optional SQLite mode takes an immediate write transaction before reading capacity, checks duplicates, inserts and commits; errors roll back. Cancellation is one atomic DELETE. All processes must use this store against the same file; arbitrary SQL writers can bypass the application capacity rule.
- Node bundled SQLite avoids installation dependencies but uses synchronous calls. Default busy timeout is 5 seconds; runtime SQLITE_BUSY errors are mapped to 503 with a one-second Retry-After header, while unrelated failures retain generic 500 responses; SQLite is a local workflow, not a distributed service. Authentication, ownership, TypeScript and rate limits remain future work.
- Tests exercise two independent server processes sharing a temporary database; this goes beyond concurrent requests serialized by one event loop. The previous four API regression tests and self-checking demo remain unchanged.

## Request path

| Step | Responsibility |
| --- | --- |
| HTTP adapter | Resolve method/path and serialize JSON |
| Validator | Reject malformed, oversized or unsupported input |
| Booking handler | Check class, duplicate and capacity; update state |
| Error adapter | Return a documented HTTP status and error string |

See `examples/demo-output.json` for actual generated output. Random booking UUIDs are intentionally omitted from the summary; assertions still use the returned booking ID for cancellation.

## SQLite request flow

```mermaid
flowchart TD
  A[Validated booking] --> B[BEGIN IMMEDIATE]
  B --> C[Check class, duplicate and capacity]
  C --> D[Insert and COMMIT]
  C --> E[ROLLBACK and HTTP error]
```

Version 1 initialization creates tables in a transaction and seeds one synthetic class without replacing existing data. A newer schema version is rejected. Use a dedicated database file; there is no upgrade/downgrade or backup tool yet. SQLite itself is provided by the Node runtime; no additional upstream source was copied. Existing Express attribution remains unchanged.


## 1 December 2026 — contention recovery fix

Reproduced a locked writer returning HTTP 500 after the busy timeout. Added a narrow SQLite busy-result adapter around reads, booking transactions and cancellation. Failed BEGIN is not rolled back as though a transaction had started; errors inside a started booking transaction still roll back. The HTTP layer forwards retry advice without exposing database details. Ten tests now cover writer/exclusive locks, recovery, validated timeout configuration and a non-busy error control. This adds operational error handling to the prototype; TypeScript, ownership/auth and upgrade migrations remain planned. No upstream code changed.
