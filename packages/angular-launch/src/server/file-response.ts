import { httpResponseHeaders } from "./http-headers.js";
import { isMediaType } from "./media-type.js";
import type { ResponseEffects } from "./response-effects.js";

// What a file response varies on beyond the call's own selectors: the user's cookies, and the
// Fetch Metadata the site and destination checks read, so a cached response is never reused
// for a request those checks would refuse.
const fileVary = "Cookie, Sec-Fetch-Site, Sec-Fetch-Dest";

/**
 * The `Content-Type` a file response sends for `blob`: its `type` when the whole value is one
 * RFC 9110 media type, otherwise `application/octet-stream`, as `Headers` stores it.
 *
 * @remarks
 * An empty type, `bogus`, or a list such as `text/plain;charset=gbk, text/html` (whose last
 * type a browser's MIME extraction would pick) all become `application/octet-stream`. A valid
 * type loses trailing whitespace, as `Headers` normalizes a value, so `image/png; ` is served,
 * and seen by `/testing`, as `image/png;`.
 *
 * @param blob - The handler's result.
 * @returns The served media type.
 */
export function fileContentType(blob: Blob): string {
  const type = blob.type;

  if (isMediaType(type)) {
    // A media type starts with a token, so only its end can hold the whitespace `Headers` strips.
    let end = type.length;

    while (type[end - 1] === " " || type[end - 1] === "\t") {
      end -= 1;
    }

    return type.slice(0, end);
  }

  return "application/octet-stream";
}

/** What a file response says about its `Blob`: its served type, name and disposition. */
export interface FileRepresentation {
  /** The `Content-Type`, from {@link fileContentType}. */
  readonly type: string;
  /** A `File`'s non-empty name, read once; `undefined` for a `Blob` or an unnamed `File`. */
  readonly name: string | undefined;
  /**
   * `inline`, with the name as an ASCII `filename` fallback and an RFC 8187 `filename*` when
   * there is one.
   */
  readonly disposition: string;
}

/**
 * Reads `blob`'s type and name once and builds what its file response sends, for the HTTP
 * response and `/testing` alike.
 *
 * @param blob - The handler's result.
 * @returns The served type, name and disposition.
 * @throws What `blob`'s getters throw, and `URIError` for a name that isn't a well-formed
 * string, such as one a subclass's getter returns with an unpaired surrogate.
 */
export function fileRepresentation(blob: Blob): FileRepresentation {
  const type = fileContentType(blob);
  let name: string | undefined;

  if (blob instanceof File) {
    name = blob.name;
  }

  if (name === undefined || name === "") {
    return { type, name: undefined, disposition: "inline" };
  }

  const fallback = name.replace(/[^\x20-\x7e]|["\\]/gu, "_");
  // `encodeURIComponent` leaves `'`, `(`, `)` and `*` as they are; RFC 8187's attr-char doesn't
  // allow them.
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );

  return { type, name, disposition: `inline; filename="${fallback}"; filename*=UTF-8''${encoded}` };
}

/**
 * The 200 response of a file procedure: `blob`'s bytes and Launch's file headers.
 *
 * @remarks
 * `Cache-Control` is the call's when it set one, otherwise `private, no-store`; `Vary` lists
 * the call's selectors, if any, then `Cookie, Sec-Fetch-Site, Sec-Fetch-Dest`. The rest follows
 * {@link httpResponseHeaders}.
 *
 * @param blob - The handler's result.
 * @param effects - The call's cookies and headers, already committed.
 * @returns The response.
 * @throws As {@link fileRepresentation}.
 */
export function fileResponse(blob: Blob, effects: ResponseEffects): Response {
  const callVary = effects.headers.get("vary");
  let vary = fileVary;

  if (callVary !== null && callVary !== "") {
    vary = `${callVary}, ${fileVary}`;
  }

  const { type, disposition } = fileRepresentation(blob);
  const headers = httpResponseHeaders(
    {
      "content-type": type,
      "content-length": String(blob.size),
      "content-disposition": disposition,
      "cache-control": effects.headers.get("cache-control") ?? "private, no-store",
      vary,
      "x-content-type-options": "nosniff",
    },
    effects,
  );

  return new Response(blob, { status: 200, headers });
}
