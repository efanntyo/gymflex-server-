# Engineering notes and contribution boundary

## Source and added behavior

| Layer | Origin | Added work in this portfolio |
| --- | --- | --- |
| Recursive route mapping | Adapted from the pinned MIT Express example in THIRD_PARTY_NOTICES.md | Native Node HTTP registry and asynchronous handlers |
| Booking workflow | New portfolio code | Capacity checking, duplicate rejection, cancellation and synthetic data |
| Request handling | New portfolio code | Content-type/JSON/size validation and structured errors |
| Verification | New portfolio code | Concurrent capacity regression tests and a self-checking HTTP demo |

No Express runtime code is bundled; the route-map pattern is adapted with its license notice retained. These are new demonstrations, not reconstructed historical client deliverables.

## Decisions and trade-offs

- Native Node HTTP keeps setup dependency-free and exposes request/response behavior directly.
- Each demo starts an ephemeral localhost server, performs real HTTP requests, asserts the expected statuses and shuts down. No manually running server or fixed free port is required.
- The capacity check and insertion have no await between them. They are serialized within one event loop; this does not provide correctness across multiple processes or durable storage.
- In-memory data and synthetic identifiers make the demo disposable. Authentication, ownership, transactional persistence and rate limits remain future work.

## Request path

| Step | Responsibility |
| --- | --- |
| HTTP adapter | Resolve method/path and serialize JSON |
| Validator | Reject malformed, oversized or unsupported input |
| Booking handler | Check class, duplicate and capacity; update state |
| Error adapter | Return a documented HTTP status and error string |

See `examples/demo-output.json` for actual generated output. Random booking UUIDs are intentionally omitted from the summary; assertions still use the returned booking ID for cancellation.
