# Launch serves files through a dedicated `file` procedure kind

A route's `.remote()` gets a fifth builder, `file`, whose handler returns a `Blob` (a `File` to name it). One procedure gives a page two things: a typed file URL, `GET /_rpc/<namespace>/<procedure>?input=<strict JSON>`, which `<img src>`, `href` and `<a download>` load directly, and a callable that fetches the same response as a `Blob`. Queries and mutations stay strict JSON: neither returns binary. Estia had hand-written endpoints beside Launch for attachment previews and downloads, with their own session and same-origin checks; a `file` procedure runs the route's stages, middleware, validation, declared errors and outcomes like every other kind, so those checks live in one pipeline.

## Considered options

- **Let queries return a `Blob`:** keeps four kinds, but a query is a `POST` with a JSON envelope that `<img>` and links can't make, it enters Angular's transfer cache and TanStack's cache during server rendering, and its result type would stop being strict JSON for every consumer of `QueriesOf`.
- **A response-returning escape hatch (`handler` returns a `Response`):** maximally flexible, but every header Launch must own for safety (type, disposition, sandbox, `Vary`) would be the handler's to get right, and the typed URL and `Blob` callable would have nothing to build on.
- **Leave downloads to endpoints outside Launch:** what Estia did; each app re-implements authentication, same-origin checks and header policy for its files.

## Consequences

Files travel over a `GET`, the first non-`POST` HTTP transport: their same-origin rule reads `Sec-Fetch-Site` and `Sec-Fetch-Dest` instead of `Origin`, which same-origin `GET`s don't carry (ADR 0011, SPEC §HTTP request checks "File branch"). Because the URL is loaded by the browser, the input travels in it: it must be small strict JSON (hosts cap URLs at 16–64 KB) and non-secret, since history, logs and server-rendered HTML keep it. A file URL and its response headers become public contract from 1.0, unlike the rest of the wire, because pages and bookmarks hold it. `ProcedureKind` gains a member, a breaking change for an exhaustive `switch` on it. Files have no TanStack options, never enter the transfer cache or hydration state, and their callable is refused while rendering; building the URL works there. `Range`, `HEAD` and `attachment` dispositions aren't provided.

Evidence: plan-4.md, prototype-1.md, prototype-2.md, prototype-3.md and design-review-1/2/3 in the work evidence of item 8e9b4b13 (2026-11-29T13-47-46-721Z…); alignment decisions D5, D6, D10 in 2026-11-29-launch-file-support-alignment.
