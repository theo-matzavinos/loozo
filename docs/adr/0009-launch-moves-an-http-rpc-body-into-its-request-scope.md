# Launch moves an HTTP RPC's body into its request scope instead of cloning it

`handleRequest` binds an HTTP RPC's incoming request into its request scope by moving the body into the scope's request (`new Request(request, { headers })`) and reads the envelope from there, so stages, middleware and handlers get a request whose body was already read. It used to give the scope a clone and read the original, and the clone's unread tee branch held the body for the call's lifetime: in the bench's paired Node 24.21.0 `arrayBuffers` delta, read while a 1 MB mutation's handler runs, that was 1,006,966 B (the body) before and 0 B after. What callbacks lose is the private `{ input }` envelope: procedure middleware and handlers get its validated input as `input`, route middleware gets `undefined` and stages none. The generated `createRequestScope` and `callProcedure` still clone, so a page request's or a test's body stays readable for the caller.

## Considered options

- **Keep cloning:** callbacks could read the envelope, at the cost of Launch keeping an unread branch of every streamed RPC body, uploads and long calls included.
- **Read the original, give the scope a body-less copy:** callbacks would see `body === null` and `text()` = `""` on a `POST`, which reads as "nothing was sent", and step 5's refusal of an already-read body would need its own check.
- **Stop cloning in the public `createRequestScope` too:** would also cover a page `POST` whose body the app reads through `REQUEST`, but the host's original request would become unusable, against that function's documented promise.

## Consequences

A stage, middleware or handler that reads or clones `request`'s body over HTTP gets a `TypeError`; when that error escapes the pipeline, the call answers `INTERNAL` (or, once a stream started, ends with an error event), though a wrapping middleware can still turn it into another outcome. Under `callProcedure` the default request has no body, and a supplied one starts unread and is shared by the callbacks, so a read there can pass and still fail over HTTP. SPEC §HTTP request checks and the testing docs say so. On workerd, a body the host partly read or cancelled before `handleRequest` is now refused with `INTERNAL` too (from workerd's source; not run). A page `POST` whose streamed body the app reads through `REQUEST` still leaves the original's tee branch holding it. The transfer removes Launch's unread branch, not every buffer: reading still holds the body for parsing, and a host or runtime may keep a byte-backed body's source alive.

Evidence: plan-4.md, prototype-1.md, prototype-2.md and design-review-1/2/3 in the work evidence of item 9d9d7c0a (2026-11-29T12-16-13-264Z…).
