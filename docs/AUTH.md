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

Fourteen runtime tests cover both stores, missing/invalid credentials, spoofing, owner/non-owner cancellation, duplicate booking, malformed configuration and caller mutation isolation, alongside previous concurrency and busy-lock regressions. The compiler and three self-checking demos run in CI. The restart demo explicitly excludes inherited GYMFLEX_MEMBERS from its own child processes so it stays an isolated open-mode persistence test.

This is a pre-provisioned token demonstration. It has no token expiration, refresh/revocation endpoint, rate limit, authorization roles or identity-provider integration. Restart with changed configuration to change accepted tokens. TLS and a real credential lifecycle are outside this localhost prototype. It is not a production authentication service.
