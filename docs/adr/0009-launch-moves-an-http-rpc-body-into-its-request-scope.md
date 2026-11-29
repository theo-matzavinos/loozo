# Launch moves an HTTP RPC's body into its request scope instead of cloning it

`handleRequest` binds an HTTP RPC's incoming request into its request scope by moving the body into the scope's request (`new Request(request, { headers })`) and reads the envelope from there, so stages, middleware and handlers get a request whose body was already read. It used to give the scope a clone and read the original, and the clone's unread tee branch held the whole body for the call's lifetime: 1,006,966 B extra for a 1 MB mutation in the bench's server memory rows, 0 B after. What callbacks lose is the private `{ input }` envelope, which they get validated as `input`; the generated `createRequestScope` and `callProcedure` still clone, so a page request's or a test's body stays readable for the caller.

## Considered options

- **Keep cloning:** callbacks could read the envelope, at the cost of a second copy of every RPC body, uploads and long calls included.
- **Read the original, give the scope a body-less copy:** callbacks would see `body === null` and `text()` = `""` on a `POST`, which reads as "nothing was sent", and step 5's refusal of an already-read body would need its own check.
- **Stop cloning in the public `createRequestScope` too:** would also cover a page `POST` whose body the app reads through `REQUEST`, but the host's original request would become unusable, against that function's documented promise.

## Consequences

A stage, middleware or handler that reads or clones `request`'s body over HTTP fails with `TypeError` (the call answers `INTERNAL`), while the same code passes under `callProcedure`; SPEC §HTTP request checks and the testing docs say so. On workerd, a body the host partly read or cancelled before `handleRequest` is now refused with `INTERNAL` too (from workerd's source; not run). A page `POST` body read through `REQUEST` still holds a second copy.

Evidence: plan-4.md, prototype-1.md, prototype-2.md and design-review-1/2/3 in the work evidence of item 9d9d7c0a (2026-11-29T12-16-13-264Z…).
