# In-process credential revocation

Node 24+, synthetic data only:

```sh
npm run demo:revocation
npm test
npm run typecheck
```

[Complete actual output](../examples/revocation-demo-output.json) covers memory and temporary SQLite: book as Alice, revoke her token, deny cancellation/POST with generic 401, deny Bob's attempt to cancel her booking with 404, then allow Bob to book/cancel his own slot. Alice's booking remains, consuming one slot. Tokens are not printed. The walkthrough creates/stops its own loopback servers and removes the temporary database directory.

## Trusted embedding API

```js
import { createServer } from './src/server.mjs';
const server = createServer({ members: [
  { memberId: 'alice', token: 'synthetic-alice-token-0000000000000000' }
] });
server.revokeMemberCredential('synthetic-alice-token-0000000000000000'); // true
server.revokeMemberCredential('synthetic-alice-token-0000000000000000'); // false
```

The caller must already hold the server object in the same process. No HTTP administrative route, environment revocation flag, login/issuer or CLI administration command is introduced. The underlying callable authenticator also exposes `auth.revoke(token)`. It stores only token digests and a private revoked bit. True means this call newly revoked a configured token; false means unknown, malformed, already revoked, or authentication is disabled for this server. Inputs are not logged and caller credential objects are not mutated. This return value is for the trusted caller; it is not an unauthenticated lookup endpoint.

Revocation takes effect for subsequent booking admission checks. A real POST upload admitted before revocation is checked again after body parsing and before any mutation, using the same live authenticator state. Denial is the existing generic `{ "error": "Authentication required" }`, HTTP 401 and `WWW-Authenticate: Bearer`, without disclosing expired versus revoked versus unknown. DELETE/store operations are synchronous after authorization and cannot be interrupted halfway by this method. Public GETs remain public. Revocation does not terminate sockets, undo completed work, cancel bookings or transfer ownership.

## Lifecycle boundary

**The revoked bit belongs only to this authenticator/server instance. It is not stored in SQLite, shared across processes or retained across restart.** Creating a fresh authenticator with the same configured token authorizes it again if it has not expired. The test suite explicitly demonstrates this reset. Do not treat this API as durable incident response or a distributed identity service. For a stopped-process configuration change, replace/remove the credential before restarting, as described in the existing [manual provisioning workflow](REPROVISIONING.md); a durable revocation store, migrations, issuer and overlapping rotation remain future work.

The demo is original Efanntyo MIT work. Auth uses the existing constant-time digest comparison; no new cryptographic protocol or upstream code added. Existing route-map attribution/notices are retained. Six new runtime methods cover selective/sticky/reset behavior, malformed/unknown/repeated revocation, both-store ownership/capacity and partial-upload denial, plus portable real demo output. Strict compile-only controls check the API's token/result types. No production-readiness or historical client-delivery claim.

The [two-process restart walkthrough](REVOCATION_RESTART.md) now verifies this lifecycle boundary through actual HTTP requests and one retained SQLite booking, including an unknown-token control after restart. Run `npm run demo:revocation-restart`. No production revocation behavior is changed by the demonstration.
