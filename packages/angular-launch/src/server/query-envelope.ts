import { parseJson } from "../json.js";

/**
 * The `{ input }` envelope a channel's or file's URL carries: exactly one search parameter,
 * `input`, holding strict JSON.
 *
 * @param url - The request URL.
 * @returns The envelope, or `undefined` when the query is malformed.
 */
export function queryEnvelope(url: URL): { readonly input: unknown } | undefined {
  const entries = [...url.searchParams];

  if (entries.length !== 1 || entries[0][0] !== "input") {
    return undefined;
  }

  try {
    return { input: parseJson(entries[0][1]) };
  } catch {
    return undefined;
  }
}
