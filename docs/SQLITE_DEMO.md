# Persistent booking walkthrough

From the cloned repository on Node 24, run `npm run demo:sqlite`. This command uses bundled Node modules and the typed server through its existing CLI wrapper. It does not require the compiler dependencies; `npm ci` and `npm run typecheck` remain the separate development checks.

| Phase | Operation | Assertion |
| --- | --- | --- |
| First process | Book synthetic member | 201, remaining capacity 1 |
| Restart | Stop process; start another with the same temporary file | Different process ID; remaining capacity still 1 |
| Second process | Repeat original member | 409 duplicate |
| Second process | Cancel using the ID returned before restart | 200, same ID, remaining capacity 2 |
| Second process | Book replacement member | 201, remaining capacity 1 |
| Cleanup | Stop owned process and remove generated directory | Directory no longer exists |

The stdout summary omits UUIDs, process IDs, ports and temporary paths so it can be compared with [the committed example](../examples/sqlite-demo-output.json). Assertions still use the actual returned UUID and process IDs. Only the generated temporary directory is deleted. The child environment overrides PORT to 0 and GYMFLEX_DB to the temporary file; caller-specified demo databases remain untouched. GYMFLEX_MEMBERS is excluded from these child processes so the persistence walkthrough stays in open synthetic mode.

Startup and HTTP requests have deadlines; shutdown sends SIGTERM and has a 5-second SIGKILL fallback. Errors propagate to a nonzero exit. CI runs the walkthrough after typecheck, runtime regression tests and the existing memory walkthrough. The demo can also run from another working directory using an absolute script path.

This is a synthetic local demonstration of persistence and capacity recovery, not the separate authentication walkthrough, a distributed database benchmark or a complete booking application. It does not test simultaneous processes itself; the existing two-process regression test covers that separate behavior.
