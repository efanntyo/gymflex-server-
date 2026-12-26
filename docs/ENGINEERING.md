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
- Node bundled SQLite avoids installation dependencies but uses synchronous calls. Default busy timeout is 5 seconds; runtime SQLITE_BUSY errors are mapped to 503 with a one-second Retry-After header, while unrelated failures retain generic 500 responses; SQLite is a local workflow, not a distributed service. Pre-provisioned member authentication and cancellation ownership are optional; credential lifecycle and rate limits remain future work.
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

Reproduced a locked writer returning HTTP 500 after the busy timeout. Added a narrow SQLite busy-result adapter around reads, booking transactions and cancellation. Failed BEGIN is not rolled back as though a transaction had started; errors inside a started booking transaction still roll back. The HTTP layer forwards retry advice without exposing database details. Ten tests now cover writer/exclusive locks, recovery, validated timeout configuration and a non-busy error control. This adds operational error handling to the prototype; credential lifecycle and upgrade migrations remain planned. No upstream code changed.


## Strict TypeScript contract milestone

The HTTP and SQLite implementations are now `.mts` source files checked under strict TypeScript 5.9.3. The shared store interface makes persistence adapters agree on booking IDs, remaining capacity and cancellation results. Unknown JSON is narrowed before field use; caught values are narrowed before SQLite error-code checks. Four negative compile fixtures reject incompatible adapter and argument shapes. Node 24 strips erasable type syntax during execution; it does not typecheck, so CI separately installs locked development tools and runs the compiler before runtime tests. `.mjs` wrappers retain the original consumer entry paths.

One explicit SQL row-shape assertion remains for class summaries. The [24 December startup gate](DATABASE_SETUP.md#24-december--managed-schema-1-compatibility) now checks the managed version-1 DDL, but does not validate stored row contents or database integrity. TypeScript, @types/node and transitive undici-types are development-only packages with licenses recorded in package-lock.json; no package source was copied into this repository. Existing pinned Express adaptation and notice are unchanged.


## Persistent walkthrough

`scripts/demo-sqlite.mjs` adds a user-facing self-checking SQLite workflow through the real CLI entry point. It starts two sequential processes against one isolated temporary file, reuses the original booking ID after restart and verifies that cancellation releases capacity. Startup/request/shutdown deadlines keep failures bounded; the finally path stops the owned process and removes only its generated temporary directory. This complements the existing simultaneous-process capacity tests; it is not a new auth feature or a latency benchmark.


## 2 December 2026 — member-token identity and ownership

An optional authenticator validates configured members before startup, hashes tokens and uses fixed-length digest comparisons. Booking requests must match the authenticated member. SQLite cancellation uses a single DELETE with both booking ID and member ID, keeping ownership enforcement atomic; memory mode checks the stored owner before deletion. Non-owner and missing-ID cancellation share a 404 response. Existing routes stay usable in explicitly unconfigured synthetic mode. See [AUTH.md](AUTH.md) for the exact boundary, examples and tests. No upstream auth implementation or company data was copied.
## Database setup guard — 3 December 2026

The store now reads its schema version and checks for non-internal objects under the initialization writer transaction. Nonempty version-0 files fail before DDL or version assignment. Two new regressions verify schema/row/version preservation and lock release, including a table name that distinguishes a literal `sqlite_` prefix from a LIKE wildcard. Full validation: 16 runtime tests, strict typecheck and three demos. [Reproduction and supported setup boundary](DATABASE_SETUP.md). This is original portfolio code; upstream route-map attribution remains unchanged.


## 26 December 2026 — trusted local token replacement

The synchronous rotation method validates token shape, previous membership, historical digest reuse and optional expiry before mutation. It preserves member identity and existing expiry unless explicitly overridden, and resets only the selected entry's local revoked bit. The existing post-body authorization gate rejects an admitted old-token upload after replacement. Seven new runtime methods bring the suite to66; strict TypeScript and nine existing walkthroughs pass. A runnable [embedding example and lifecycle contract](ROTATION.md) explain the instance/reset boundary and unbounded lifetime digest history. No SQLite/schema/dependency/issuer/public-admin change, durable/shared lifecycle or production authentication release is claimed.
