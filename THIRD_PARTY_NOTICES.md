# Upstream reference and modifications

Reference: Express route-map example, MIT license.
https://github.com/expressjs/express/blob/43fca52d28a422c8be48fd489cbd4f2d6152bab6/examples/route-map/index.js

`mapRoutes` adapts the example's recursive traversal and method/path registration into a native Node HTTP handler registry. Changes: Map-based keys, async handlers, no Express dependency, JSON responses, request validation, body-size limits, capacity enforcement and booking cancellation. The upstream license is retained in `licenses/express-MIT.txt`.

Original additions are MIT licensed. This new demo does not reproduce unpublished client software.

The adapted route traversal now lives in `src/server.mts`, with `src/server.mjs` retaining its compatibility exports. The TypeScript migration preserves the same pinned upstream reference and MIT license. Development dependencies are pinned in package-lock.json (TypeScript: Apache-2.0; @types/node and undici-types: MIT); no dependency implementation is vendored.
