# Development milestones

## 1 December 2026 — strict TypeScript backend

Migrated the HTTP server and transactional SQLite store to erasable `.mts` TypeScript, added shared store/route/data contracts and strict no-emit checking, and retained `.mjs` compatibility entry points. Node 24 is the supported runtime. Runtime has no npm dependencies; compiler and Node type declarations are locked development dependencies.

Validation: strict typecheck with four negative contract cases; all 10 runtime tests, including two independent HTTP processes against SQLite; the original self-checking demo. Commands: `npm ci`, `npm run typecheck`, `npm test`, `npm run demo`. CI executes these checks. Authentication, member ownership and schema upgrades beyond version 1 remain planned. No complete application or production release is claimed.

Earlier the same day, a reproduced SQLITE_BUSY response was corrected from generic 500 to retryable 503 with Retry-After. Its recovery coverage is retained.


## 1 December 2026 — reproducible SQLite restart walkthrough

Added `npm run demo:sqlite`: two sequential real server processes, one temporary database, restart persistence, duplicate rejection, cancellation and replacement checks, plus verified cleanup. The default memory demo remains available. The documented JSON summary is captured from an actual run and CI executes the new command. No backend source, schema or authentication behavior changed in this walkthrough milestone.
