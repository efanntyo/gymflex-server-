# Verify the revocation restart boundary

Requires Node 24+, from the repository root:

```sh
npm run demo:revocation-restart
```

The walkthrough starts **two real child server processes**, sequentially, against one new temporary SQLite database. Each process uses identical synthetic credentials through the same production createServer/createSqliteStore APIs. The trusted demo fixture exposes only a local parent IPC message to call the existing in-process revocation method; it is not a production CLI administration feature or HTTP admin endpoint. The fixture refuses direct invocation without IPC. No API keys, external services or existing database are needed.

[Complete actual output](../examples/revocation-restart-demo-output.json).

| Phase | Request/control | Actual status | What is demonstrated |
| --- | --- | ---: | --- |
| Process 1 | Owner books | 201 | Booking created in SQLite |
| Process 1, after trusted revocation | Same token cancels | 401 | Current instance denies token; booking remains |
| Process 2, same configuration after complete stop | Unknown token cancels | 401 | Authentication still enabled |
| Process 2 | Original token books same class again | 409 | Original token is authorized again, and old booking remains |
| Process 2 | Original token cancels retained booking | 200 | Same owner has regained access; final capacity is two |

The driver also asserts one remaining slot before and after restart, generic Bearer denial before restart, successful owner cancellation of the same random booking ID, clean process exits and token absence from the closed database bytes. IDs/ports/PIDs/tokens are not printed in the stable report. It removes the temporary database directory, including on assertion failure. Child configuration ignores inherited GYMFLEX_MEMBERS/GYMFLEX_DB/PORT; tests protect an unrelated sentinel file. Only the parent holding the child IPC channel can trigger the synthetic revocation step. Shutdown closes the store and IPC channel; parent disconnect also requests shutdown.

## Interpretation

This is an executable demonstration of an **existing limitation**: the revoked bit belongs to one authenticator instance and is not persisted to SQLite or distributed across processes. Restart with the same unexpired token reauthorizes it. Bookings/ownership persist independently. It does not implement durable revocation, overlapping rotation, issuer/identity-provider integration or automatic credential replacement. The earlier [manual reprovisioning walkthrough](REPROVISIONING.md) shows a different operation: changing configured credentials while stopped.

The production auth/store/schema code is unchanged by this demonstration. Three additional methods verify portable exact output, inherited-config/sentinel isolation and failure without false success when revocation is disabled or the child fails startup. The suite now has 36 methods/seven walkthroughs; strict typechecking remains configured in CI. Original MIT demo work and synthetic data only; existing upstream attribution/notices retained. No historical client-delivery or complete authentication release claim.
