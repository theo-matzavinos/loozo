import type { ResponseEffects } from "./response-effects.js";

// Headers that describe a body's bytes or send the client elsewhere. Launch writes them only for
// a body it built itself, so a value the call set can't misdescribe a frame, announce a range
// Launch doesn't serve, or make `fetch` follow a redirect instead of reading its frame.
const representationHeaders = [
  "content-length",
  "content-disposition",
  "content-range",
  "content-encoding",
  "transfer-encoding",
  "accept-ranges",
  "location",
];

/**
 * The headers of an ordinary HTTP response Launch builds: a JSON frame, an event stream, a
 * file or a host refusal. A channel's `101` doesn't take them.
 *
 * @remarks
 * The call's headers come first, without its representation headers and `Location`; then
 * Launch's own replace the call's of the same name; then Launch appends its
 * `Content-Security-Policy: sandbox` field beside any policy the call set, so the call can add
 * policies but never remove the sandbox; then each cookie adds a `Set-Cookie` header.
 *
 * @param own - Launch's own headers for the response.
 * @param effects - The call's cookies and headers, when the call reached `runProcedure`.
 * @returns The response headers.
 */
export function httpResponseHeaders(
  own: Readonly<Record<string, string>>,
  effects: ResponseEffects | undefined,
): Headers {
  const headers = new Headers(effects?.headers);

  for (const name of representationHeaders) {
    headers.delete(name);
  }

  for (const [name, value] of Object.entries(own)) {
    headers.set(name, value);
  }

  headers.append("content-security-policy", "sandbox");

  for (const cookie of effects?.cookies ?? []) {
    headers.append("set-cookie", cookie);
  }

  return headers;
}
