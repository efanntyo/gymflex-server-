# Gymflex API Lab

[![Tests](https://github.com/efanntyo/gymflex-server-/actions/workflows/tests.yml/badge.svg)](https://github.com/efanntyo/gymflex-server-/actions/workflows/tests.yml)

A runnable Node.js booking API demonstrating validation, capacity constraints and regression testing. New portfolio implementation using synthetic data; it does not contain historical client code.

## Try the complete workflow

Node.js 22+ and Git are required. No npm packages, database or external account are required.

```bash
git clone https://github.com/efanntyo/gymflex-server-.git gymflex-api-lab
cd gymflex-api-lab
npm run demo
```

The command starts its own localhost server, books two slots, checks duplicate/full-class errors, cancels a booking, fills the released slot, asserts the results and stops the server. It exits unsuccessfully if a check fails.

Expected summary: HTTP statuses `[201, 409, 201, 409, 200, 201]`, zero remaining slots and `checks_passed: true`. See [actual demo output](examples/demo-output.json).

For a persistent local session, run `npm start` and use the curl requests below. For regression coverage, run `npm test`.

## Run and test

Node.js 22+; no npm packages required. Tested locally with Node 24.

```bash
npm test
npm start
```

```bash
curl http://127.0.0.1:3000/classes
curl -X POST http://127.0.0.1:3000/bookings -H 'Content-Type: application/json' -d '{"classId":"strength-101","memberId":"demo-1"}'
```

## API

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/health` | Demo health check |
| GET | `/classes` | Synthetic classes and remaining slots |
| POST | `/bookings` | Book with `classId` and `memberId`; 201 or validation/conflict error |
| DELETE | `/bookings?id=...` | Cancel a booking and release capacity |

## Design and verification

The route registry adapts [Express's recursive route-map example](THIRD_PARTY_NOTICES.md) to native Node HTTP. Tests exercise 12 simultaneous booking requests against 2 slots, duplicate prevention, cancellation, malformed JSON, null payloads, body limits and unsupported content types.

## Limits and next work

In-memory storage resets on restart. No authentication or ownership checks; keep this demo on localhost and use synthetic data. Capacity control works within one process only. A real deployment needs database transactions/constraints, authentication, authorization, durable storage and operational limits. Next milestone: a TypeScript service with a transactional SQL backend and migrations.

See [contribution guidelines](CONTRIBUTING.md), [source notices](THIRD_PARTY_NOTICES.md) and [portfolio index](https://github.com/efanntyo/efanntyo/blob/main/docs/PROJECTS.md).


[Engineering decisions and contribution map](docs/ENGINEERING.md).
