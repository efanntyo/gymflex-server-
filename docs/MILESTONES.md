# Development milestones

## 1 December 2026 — strict TypeScript backend

Migrated the HTTP server and transactional SQLite store to erasable `.mts` TypeScript, added shared store/route/data contracts and strict no-emit checking, and retained `.mjs` compatibility entry points. Node 24 is the supported runtime. Runtime has no npm dependencies; compiler and Node type declarations are locked development dependencies.

Validation: strict typecheck with four negative contract cases; all 10 runtime tests, including two independent HTTP processes against SQLite; the original self-checking demo. Commands: `npm ci`, `npm run typecheck`, `npm test`, `npm run demo`. CI executes these checks. Authentication, member ownership and schema upgrades beyond version 1 remain planned. No complete application or production release is claimed.

Earlier the same day, a reproduced SQLITE_BUSY response was corrected from generic 500 to retryable 503 with Retry-After. Its recovery coverage is retained.


## 1 December 2026 — reproducible SQLite restart walkthrough

Added `npm run demo:sqlite`: two sequential real server processes, one temporary database, restart persistence, duplicate rejection, cancellation and replacement checks, plus verified cleanup. The default memory demo remains available. The documented JSON summary is captured from an actual run and CI executes the new command. No backend source, schema or authentication behavior changed in this walkthrough milestone.


## 2 December 2026 — pre-provisioned member tokens

Added optional bearer-token member identity and owner-only cancellation to memory and SQLite stores. Missing/invalid tokens return 401 with challenge; attempts to book as another member return 403; non-owner cancellation returns the same 404 as a missing booking. Added configuration validation, four authentication test groups (14 total runtime tests) and a self-checking auth demo with committed output. Existing demos remain available, with the SQLite walkthrough excluding inherited auth configuration. This delivers a local member-token milestone, not a full login/identity lifecycle or production authentication release.
## 3 December 2026 — reject unrelated unversioned databases

Fixed a reproduced startup defect that could add Gymflex tables and set schema version 1 on a nonempty unversioned database. Validation now happens inside the initialization writer transaction, before any DDL. Added two preservation/lock-release regression cases; strict typecheck, 16 runtime tests and all three demos pass. Existing version-1 persistence remains supported. This is a setup-safety fix, not a new migration or complete-app release. See [database setup](DATABASE_SETUP.md).

## 11 December 2026 — optional pre-provisioned credential expiry

Added validated/snapshotted Unix-millisecond expiry, inclusive boundary denial and a second POST authorization check after reading the body. The default nonexpiring/open modes and SQLite schema remain unchanged. Both-store real HTTP and partial-upload tests, compile-only negative cases and a no-sleep expiry walkthrough bring the runtime suite to24 methods/four walkthroughs. This is an expiry increment, not a complete credential lifecycle: token issuance, overlapping rotation, revocation, identity-provider integration and monotonic/global execution guarantees remain pending. See [configuration, exact output and limits](AUTH.md#optional-expiry-11-december-2026).

## 11 December 2026 evening — real CLI expiry/provisioning walkthrough

Added a three-process SQLite workflow using actual environment configuration: retained booking under an explicitly expired credential, then owner cancellation after stopped-process manual replacement.27 tests/five walkthroughs include copied-runtime controls for disabled expiry and startup failure, plus inherited-config/file isolation. Auth/store/schema source is unchanged. This is reproducibility/setup evidence, not automatic issuance, rotation, revocation or a complete authentication service. [Commands and exact limitations](REPROVISIONING.md).

## 16 December 2026 — trusted in-process revocation

Added callable authenticator/server revocation methods with private per-instance state, generic protected-route denial and the existing post-body recheck. Six new runtime methods bring the suite to 33; six walkthroughs/strict TypeScript checks pass. Both memory and SQLite retain owner bookings and other-member access. This is an embedding API, not an HTTP admin service or durable/shared revocation ledger; fresh instances reset the revoked bit. [Protocol, demo and precise lifecycle boundary](REVOCATION.md).

## 16 December evening — real-process revocation-reset evidence

A two-process SQLite walkthrough now demonstrates instance-local revocation loss across restart while booking ownership persists. Three new portable/failure/isolation methods bring the suite to 36 with seven walkthroughs. Production auth/store/schema source and prior snapshots are unchanged. This records an existing lifecycle limit, not durable revocation or a complete authentication release. [Commands, full output and interpretation](REVOCATION_RESTART.md).

## 18 December 2026 — reject negative database versions

Fixed a reproduced startup defect that adopted negative-version files and relabeled them as schema 1. Validation now rejects them before DDL under the existing writer lock. Two byte/schema/row/version/lock preservation regressions and a real CLI startup control bring the suite from 36 to 39 runtime tests; strict typecheck and seven unchanged walkthroughs pass. Existing empty-version-0 initialization and version-1 persistence remain supported. This is a narrow setup fix, not a migration, complete schema validator or production release. [Reproduction and verification](DATABASE_SETUP.md#negative-version-marker--18-december-2026).

## 18 December evening — executable database acceptance walkthrough

Added `npm run demo:database-guard`: four actual CLI rejections with exact-byte/schema/row/version/lock preservation, plus a separate empty-version-0 HTTP/startup positive control and automatic cleanup. Three portable/isolation/copied-runtime failure methods bring the suite to 42 tests/eight walkthroughs. No server/store/auth/schema code or previous output changes; this is demonstration of the earlier preservation fix, not a new migration or production-readiness release. [Try and interpret](DATABASE_SETUP.md#one-command-acceptance-walkthrough--18-december-evening).

## 20 December 2026 — classify rejected request targets as client errors

Reproduced malformed absolute-form request targets returning generic 500 in memory and SQLite modes. The adapter now maps only URL-construction TypeError to 400 JSON without echoing target/parser details. Four real-HTTP methods cover failures, valid absolute/query-bracket controls and continued service/capacity. Strict typecheck, 46 runtime tests and all eight unchanged complete walkthrough outputs pass. No auth/store/schema/dependency change or full URL-validation claim. [Reproduction and boundary](REQUEST_TARGETS.md).

## 21 December 2026 — UTF-8 request-body correctness

Reproduced per-chunk decoding accepting malformed UTF-8 before booking mutation (memory/SQLite) and corrupting valid multibyte class IDs split across chunks. Collect bounded bytes, decode once with fatal UTF-8 validation and retain prior BOM rejection before JSON parsing. Five real-HTTP regression/control methods bring the suite to 51; strict TypeScript checks and all eight complete prior walkthrough outputs pass. Exact 16,384/16,385-byte limits, valid U+FFFD input, auth recheck and storage/schema behavior retained. [Reproduction and focused command](UTF8_BODY.md). No new dependency or complete-service release claim.

## 21 December evening — isolated UTF-8 HTTP walkthrough

`npm run demo:utf8` now exposes the morning repair through real embedded memory/SQLite HTTP servers, malformed-byte/BOM rejection, exact 16,384/16,385-byte controls and explicitly provisioned split/single-chunk Unicode class bookings. Full saved output is deterministic; owned temporary state is removed, inherited app config/caller files retained. Three portable/negative subprocess methods bring the suite to 54 tests/nine walkthroughs; all eight prior outputs remain unchanged. [Command, sample results and precise scope](UTF8_BODY.md#one-command-walkthrough). No new server/store/auth behavior or complete-service release.


## 26 December 2026 — trusted instance-local token replacement

Added authenticator/server rotation methods: caller-provisioned replacement, fixed member ownership, expiry preservation/explicit override, rejection of all previously accepted token digests and post-body old-token denial. Seven methods bring the current suite from59 to66; strict typecheck, executable embedding example and nine existing npm walkthroughs pass. [Contract and reset boundary](ROTATION.md). This is a bounded local lifecycle increment; shared/durable revocation/rotation, identity integration and schema upgrades remain pending.
