# Expiry and manual reprovisioning across CLI restarts

## Try the full setup workflow

Node24+, no npm install or manually started server required:

```sh
npm run demo:expiry-restart
```

Or invoke `node /absolute/path/to/gymflex-server-/scripts/demo-expiry-restart.mjs` from another directory. The walkthrough creates one isolated SQLite database and starts **three real server CLI processes**, using the actual GYMFLEX_MEMBERS/GYMFLEX_DB startup configuration. Each prior process must stop successfully before the next starts. It uses ephemeral localhost ports and synthetic credentials only; inherited PORT/database/member settings are overridden and unrelated files are preserved.

1. Start with a future-dated original credential. Book one slot and stop the process.
2. Restart the same database with that credential configured with `expiresAt: 0`, an **explicit already-expired timestamp**. Its cancellation returns401; an unprovisioned replacement token also returns401. The original booking remains, so capacity stays1.
3. Stop and restart with a future-dated replacement credential for the **same member ID**. The removed original token returns401; the replacement cancels the booking created in the first process and returns200. Capacity returns to2.

This deliberately changes the expiry configuration between stages; it does not claim to wait for wall time to pass, simulate natural expiration through a restart, issue a token, or rotate/revoke one automatically. Future timestamps use the host clock plus one hour; there is no sleep. The existing [synthetic-clock expiry demo](AUTH.md#reproduce-without-sleeps) separately checks the exact boundary and the HTTP tests check expiry during partial uploads.

## Exact checked output

[Committed stdout](../examples/expiry-restart-demo-output.json) includes:

```json
{
  "server_starts": 3,
  "provisioning": "manual configuration and complete restart",
  "expired_stage_uses_explicit_past_timestamp": true,
  "http_statuses": [201, 401, 401, 401, 200],
  "remaining_after_expired_restart": 1,
  "remaining_after_replacement_restart": 1,
  "final_remaining": 2,
  "temporary_database_removed": true
}
```

The full report also checks that the two raw synthetic token strings are absent from the resulting SQLite file. This is a scoped assertion about these known values/main file, not a forensic guarantee or a credential-management audit. Success JSON appears only after all assertions, successful child shutdown and temporary-directory removal. Startup/request timeouts and assertion failures exit nonzero. Child credential/environment diagnostics are not echoed. Hard termination of the parent is outside the cleanup guarantee.

## What manual provisioning means here

The current API snapshots configured credentials at startup. An operator can stop the server and replace a member's credential in their local environment, then restart against the same database. Keep the member ID stable to retain access to that member's persisted booking ownership. Existing bookings are independent of token lifetime; expiry itself neither deletes a booking nor grants another member cancellation rights. Configuration changes do not propagate to already-running processes.

The walkthrough proves this local stopped-process workflow. It does **not** provide live configuration reload, zero-downtime/overlapping rotation, a token issuer, refresh/revocation endpoint, identity-provider adapter, distributed invalidation or production key management. It does not test Windows process signaling. The actual API/store/schema are unchanged by this demonstration. Synthetic public token literals belong only to this self-contained example; manual use should follow the random-token instructions in [AUTH.md](AUTH.md).

## Reproduce validation

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run demo:expiry-restart
```

Node24.24.0/Linux: **27 runtime tests pass**, including three new methods. The real subprocess test runs from another directory with invalid inherited auth/port settings and a synthetic unrelated database file; it checks exact stdout, preservation and no token output. A copied-runtime negative control disables expiry and must fail before reporting success. Another injects invalid child startup configuration and requires generic failure/no success output without credential diagnostics. Both failure paths finish cleanup. CI compares the walkthrough's stdout with the saved JSON alongside the four earlier walkthroughs.

Original Efanntyo walkthrough/tests under the repository MIT license, reusing this project's existing CLI process pattern. No upstream code, client data or new application feature is bundled. Earlier expiry behavior, owner predicates, SQLite schema and four demo snapshots remain unchanged. This is stronger setup/reproducibility evidence for the existing feature, not a complete-app release or a new showcase.
