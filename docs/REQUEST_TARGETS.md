# Request-target parser failures — 20 December 2026

The HTTP adapter returns **400 JSON** when Node's URL constructor rejects a request target. Previously, those parser failures fell through to the generic 500 path in both memory and SQLite modes.

## Reproduce and verify

Node 24; bundled modules only. From this repository root:

```sh
node --test test/request-target.test.mjs
```

Four methods exercise the actual loopback HTTP adapter in both storage modes. The request helper passes a literal `path` to `http.request`, preserving invalid absolute-form targets for the server instead of rejecting them in a client-side URL constructor.

| Request target | Expected result |
| --- | --- |
| `http://[?marker=private-marker` | 400, generic JSON below |
| `http://[invalid]/bookings?marker=private-marker` | 400, generic JSON below |
| `http://localhost/health` | 200, existing health JSON |
| `/health?value=[` | 200, existing health JSON |
| `/health?value=%5B` | 200, existing health JSON |

```json
{"error":"Invalid request target"}
```

Failure responses use application/json and contain neither the target nor the synthetic marker/parser diagnostic. A following health request succeeds and class capacity remains two. Each method owns its temporary resources and removes its database/directory; no configured database or external service is used. The negative methods failed on the baseline with 500 instead of 400; both valid-target methods already passed.

Run `npm ci`, `npm run typecheck` and `npm test` for strict compilation and the complete 46-method runtime suite. Existing eight demos retain their full output snapshots.

## Scope and contribution

Only TypeError thrown while constructing the URL is mapped to this client-input error. Other unexpected server/store failures retain generic 500 behavior. The standard Node HTTP parser still handles request-line syntax before this adapter. This is not a full URL/HTTP validator, host authorization rule or production-hardening claim.

The repair is original Efanntyo TypeScript portfolio code with synthetic tests. Existing Express route-map attribution, licenses and locked dependencies remain unchanged. Authentication, booking/store/schema logic and saved demo outputs are retained. Durable/shared credentials and database migrations remain separate future milestones.
