# JSON body bytes and UTF-8 boundaries

Repair implemented 21 December 2026 (WIB). The HTTP adapter now collects the bounded request bytes and performs one fatal UTF-8 decode before JSON parsing. Invalid encoding returns the existing generic **400** JSON response, `{"error":"Invalid JSON"}`, before booking mutation. The body limit remains **16,384 bytes**, not characters.

## Reproduced before the repair

The previous loop called `chunk.toString()` independently on each network chunk. This silently substituted replacement characters for invalid bytes and for valid multibyte characters split across chunks.

Three real-HTTP regression methods failed on baseline `b7ded3f`: invalid UTF-8 inside an ignored JSON note returned **201** and consumed a booking slot in both memory/SQLite; a valid synthetic Unicode SQLite class ID split inside its UTF-8 sequences returned **404** instead of **201**. The stock seeded class remains ASCII; the Unicode class is explicitly provisioned into an isolated test database, not a new public class-creation API.

## Verify the actual behavior

Node 24, no registry installation needed for this focused runtime check:

```sh
node --test test/utf8-body.test.mjs
```

Five methods cover:

- Memory/SQLite: invalid byte `ff`, truncated `c3`, overlong `c0 af` and UTF-8-encoded surrogate `ed a0 80` produce generic 400 before capacity changes; a subsequent valid Unicode note succeeds.
- SQLite: `瑜伽` reaches the store unchanged when its three-byte characters cross HTTP chunk boundaries. A separate single-chunk request produces the same class ID, and both bookings count against capacity.
- Memory/SQLite: 16,384-byte valid JSON succeeds, while 16,385-byte valid JSON returns 413 without mutation. Multibyte padding ensures a character-count implementation would be detected.

The client sends each subsequent chunk only after an observer acknowledges actual incoming data. No arbitrary sleep or assumption that separate `write()` calls become separate TCP reads is used. Servers/databases are isolated, owned and cleaned up.

Malformed UTF-8 and malformed JSON share the same response; decoder diagnostics/payloads are not echoed. A correctly UTF-8-encoded replacement character U+FFFD remains valid input. The decoder retains a leading BOM so JSON parsing continues to reject it as before; this repair does not silently expand that acceptance boundary. ASCII member-ID rules, post-body auth expiry/revocation recheck, transactional storage and all eight original walkthrough outputs remain unchanged.

This is bounded JSON transport correctness, not a full Unicode/business-schema validator. Escaped JSON surrogate handling follows `JSON.parse`; there is no Unicode normalization, compression decoder, token issuance or production-service claim. Original Efanntyo repair/tests use synthetic data and bundled Node APIs only; no new dependency or upstream code adaptation. The existing Express route-map MIT pin/notices remain intact.
