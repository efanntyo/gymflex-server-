# Trusted instance-local token replacement — 26 December 2026

A trusted embedder can call `server.rotateMemberCredential(oldToken, newToken, expiresAt?)`, or `authenticator.rotate(...)`, to replace a known member's credential synchronously. It returns `true` only after replacement. The member ID and existing booking ownership stay fixed; other members are unaffected. This is original synthetic portfolio work, not historical client source or a complete credential service.

## Run an embedding example

From this repository root on Node 24, without npm dependencies:

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { createServer } from './src/server.mjs';
const oldToken = 'synthetic-alice-token-0000000000000000';
const newToken = 'synthetic-alice-replacement-0000000000';
const app = createServer({members: [{memberId: 'alice', token: oldToken}]});
await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
try {
  assert.equal(app.rotateMemberCredential(oldToken, newToken), true);
  const statuses = [];
  for (const token of [oldToken, newToken]) {
    const response = await fetch(`http://127.0.0.1:${app.address().port}/bookings`, {
      method: 'POST', headers: {'content-type': 'application/json', authorization: `Bearer ${token}`},
      body: JSON.stringify({classId: 'strength-101', memberId: 'alice'})
    });
    statuses.push(response.status);
    await response.json();
  }
  assert.deepEqual(statuses, [401, 201]);
  console.log(JSON.stringify({statuses, checks_passed: true}));
} finally {
  await new Promise(resolve => app.close(resolve));
}
JS
```

Actual output: `{"statuses":[401,201],"checks_passed":true}`. These are public synthetic credentials; never use them as real secrets. No listener remains after the command. For both-store ownership/expiry/partial-upload coverage, run `node --test test/rotation.test.mjs` (seven methods), or `npm ci && npm run typecheck && npm test` for the full suite.

## Replacement contract

- Both tokens must satisfy the existing 32–256 base64url-character format. The old token must be the member's current token, even if expired or locally revoked. A successful replacement clears that local revoked bit.
- The replacement must never have been accepted by this authenticator, including any other member's configured token and all former tokens. Only SHA-256 digests are retained in the reuse history. Each successful rotation adds one digest; this history grows for the lifetime of the instance.
- Omitted or `undefined` expiry preserves the previous expiry. An explicit nonnegative safe integer sets Unix-millisecond expiry, including zero (immediately expired). Null, strings, fractions, negative, nonfinite or unsafe numbers return `false` without mutation. There is no implicit removal of an existing expiry.
- Invalid, unknown, identical or previously used tokens return `false`; unsuccessful calls do not consume a replacement. No token/error detail is returned. All validation precedes synchronous mutation with no await; this is atomic within one JavaScript event-loop turn.
- The old token immediately loses authorization in that instance. Protected HTTP requests retain generic 401 and `WWW-Authenticate: Bearer`. POST rechecks after body parsing, so an old-token upload admitted before rotation cannot subsequently book. Already-completed store operations are not rolled back.
- An unconfigured/open server returns `false`; this API cannot enable authentication or change a member ID. No public rotation/admin route or environment parameter is added.

## Lifecycle boundary

Rotation and its reuse history are **not persisted or shared**, including in SQLite mode. Another server instance retains its own credentials. Restarting with unchanged `GYMFLEX_MEMBERS` restores the original configured token and forgets replacement/history/revocation, while SQLite bookings persist. Trusted callers must coordinate their configuration and lifecycle separately. Do not infer cross-process or durable denial from the local tests.

The embedder supplies the new credential; there is no issuer, login/refresh endpoint, overlapping grace period, durable ledger, automatic configuration rewrite, identity-provider integration or schema migration. Existing expiry clock limitations still apply. Durable/shared lifecycle and a tested database migration beyond schema 1 remain future milestones. Existing nine npm walkthroughs and snapshots retain their contracts.

## Verification

Node 24.24.0/Linux: strict TypeScript check and all **66 runtime methods** pass. Seven added methods cover atomic validation/reuse, identity and inclusive expiry, revoked/expired replacement, instance/reset/open boundaries, memory/SQLite ownership and actual partial POST admission with no sleeps. The embedding command above was executed and its complete output checked. Nine existing npm walkthroughs ran successfully; eight saved complete outputs were byte-compared and the original memory demo's self-check passed. Only local auth/server methods changed in runtime source; store/schema/dependencies remain unchanged and Express source attribution remains pinned and unchanged.
