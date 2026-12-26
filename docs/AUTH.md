# Pre-provisioned member authentication

This optional local-demo mode maps bearer tokens to fixed synthetic member IDs. It adds identity and cancellation ownership without a login UI, password store, token issuer, OAuth provider or schema change. With GYMFLEX_MEMBERS absent, the existing open synthetic demos retain their behavior. If the variable is present but invalid/empty, startup fails before opening the database or listening.

## Self-check

```bash
npm run demo:auth
```

No npm install is needed on Node 24. The script supplies public synthetic credentials in memory, starts an ephemeral localhost server and checks statuses `[401, 403, 201, 404, 200]`: missing token, member impersonation, valid booking, another member's cancellation attempt, then owner cancellation. It verifies remaining capacity returns to 2 and prints no token values. [Actual output](../examples/auth-demo-output.json).

## CLI setup

Generate independent random tokens for each demo member using `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Keep real values in your local environment. The configuration is an array of `{ "memberId": "alice", "token": "<generated token>" }` objects in GYMFLEX_MEMBERS; optionally set GYMFLEX_DB for SQLite. Tokens must contain 32–256 base64url characters; member IDs use 1–64 ASCII letters, digits, underscores or hyphens. Duplicate IDs/tokens, malformed JSON and empty arrays fail startup. Errors do not echo credentials.

Example macOS/Linux command using an explicitly public synthetic token:

```bash
GYMFLEX_MEMBERS='[{"memberId":"alice","token":"synthetic-alice-token-0000000000000000"}]' npm start
```

PowerShell:

```powershell
$env:GYMFLEX_MEMBERS='[{"memberId":"alice","token":"synthetic-alice-token-0000000000000000"}]'
npm start
```

From another terminal:

```bash
curl -X POST http://127.0.0.1:3000/bookings -H 'Content-Type: application/json' -H 'Authorization: Bearer synthetic-alice-token-0000000000000000' -d '{"classId":"strength-101","memberId":"alice"}'
# Use the returned id:
curl -X DELETE 'http://127.0.0.1:3000/bookings?id=<returned-id>' -H 'Authorization: Bearer synthetic-alice-token-0000000000000000'
```

## Contract

| Request | Result in configured mode |
| --- | --- |
| Public GET /health or /classes | Public synthetic data |
| POST/DELETE /bookings without a valid bearer token | 401 and WWW-Authenticate: Bearer |
| POST with body memberId different from authenticated member | 403 Member mismatch; no booking inserted |
| POST for the authenticated member | Existing validation, duplicate and capacity behavior |
| DELETE by a different member or for a missing ID | Same 404 Booking not found; no capacity released |
| DELETE by owner | 200 and capacity released |

Tokens are hashed in the configured authenticator and compared using timingSafeEqual. The original credential environment is not persisted in SQLite. Cancellation checks ownership in the SQLite DELETE predicate, or against the memory booking before deletion. The server remains bound to localhost.

The initial auth milestone covered both stores, missing/invalid credentials, spoofing, owner/non-owner cancellation, duplicate booking, malformed configuration and caller mutation isolation, alongside previous concurrency and busy-lock regressions. The compiler and the existing open/persistent/auth walkthroughs run in CI; the new expiry walkthrough is described below. The restart demo explicitly excludes inherited GYMFLEX_MEMBERS from its own child processes so it stays an isolated open-mode persistence test.

This is a pre-provisioned token demonstration. It now supports optional expiry as described below, but has no refresh/revocation endpoint, rate limit, authorization roles or identity-provider integration. A trusted embedder can also use [instance-local token replacement](ROTATION.md); restart/configuration and durability limits remain explicit. TLS and a complete credential lifecycle are outside this localhost prototype. It is not a production authentication service.

## Optional expiry (11 December 2026)

Each credential may include `expiresAt`, a **nonnegative safe integer of Unix milliseconds** (UTC instant). Omit it for the existing nonexpiring behavior. A JSON string, null, negative/fractional/nonfinite or unsafe value is invalid configuration; startup fails before opening SQLite or listening. An already-expired value, including zero, is valid configuration but authorizes no requests. The expiry value is snapshotted with the hashed token; changing the caller's input object does not update the active authenticator.

Example shape (replace the illustrative instant with your intended future expiry):

```json
[{"memberId":"alice","token":"synthetic-alice-token-0000000000000000","expiresAt":1893456000000}]
```

`1893456000000` is 1 January 2030 00:00:00 UTC. It is an example, not a recommended token lifetime or a real secret. Use independent random credentials for isolated manual use as described above. Tokens are not issued or refreshed here.

At every protected route entry the server reads its clock once: `now < expiresAt` may authorize the matching token; **`now >= expiresAt` returns the same401/challenge/generic body as an invalid token**. POST checks again after parsing its body, before booking validation/mutation, so a partial upload does not extend an expired credential. DELETE is synchronous after entry authorization; expiry does not cancel a booking, terminate a running store operation, expire HTTP connections or delete stored ownership. Public GET endpoints and open mode retain their behavior. The synchronous store transaction can finish after a check; this is not real-time cancellation or a global execution deadline.

The default clock is `Date.now`. Tests/embedders may supply the trusted in-process `credentialClock` option to `createServer`, or `{now}` to `createMemberAuthenticator`; it is not an HTTP parameter or environment control. Invalid/throwing clock results fail closed with generic401. A custom clock and host wall-clock synchronization are the embedding application's responsibility. Moving the clock backwards can make a credential valid again before its timestamp; there is no monotonic revocation ledger or cross-process clock coordination. Changing environment configuration still requires recreating/restarting the authenticator; the [trusted local replacement API](ROTATION.md) changes only the active instance. One member still has one configured token; no overlapping rotation, issuer, key lifecycle or durable revocation store is implemented. A [trusted in-process revocation API](REVOCATION.md) now provides instance-local denial; restart resets it.

### Reproduce without sleeps

```sh
npm run demo:expiry
```

The real loopback walkthrough uses a deterministic synthetic clock in both memory and temporary SQLite modes. It books before expiry, advances exactly to the boundary, rejects the expired owner's cancellation/booking, rejects a foreign cancellation, and lets a nonexpiring member book/cancel normally. Expected statuses in each mode: `[201,401,404,401,201,200]`; final remaining capacity1 because the expired owner's booking is deliberately retained. [Exact output](../examples/expiry-demo-output.json). It prints no credentials, closes both servers and removes temporary files. These public synthetic credentials must never be used as real secrets.

At the midday expiry increment, Node24.24.0/Linux strict typecheck, **24 runtime tests** and **four walkthroughs** passed. Eight new methods include inclusive-boundary/mutation controls, invalid expiry/clock data, both storage modes, real partial-POST uploads expiring while awaiting a body, invalid CLI configuration/no DB creation/no credential echo, and a portable exact-output demo subprocess. Compiler-negative cases reject string expiry and a string-returning clock. Existing concurrency, SQLite busy/schema and owner predicates remain tested; no schema migration was added.

The [CLI restart/manual-provisioning walkthrough](REPROVISIONING.md) now checks the actual environment/startup path across three processes on one temporary SQLite file. Its new controls bring the current suite to27 tests/five walkthroughs; no auth/store/schema behavior is changed by that demo.
