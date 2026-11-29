import { parseJson } from "../json.js";

// The multipart body of a mutation whose input holds files, as the generated client sends
// it: an `envelope` part, `{ input, files }` with each file's place `null` in `input`, then
// one `file` part per entry of `files`, in order. The wire is private (SPEC §Stability).

const metadataKeys = ["path", "name", "type", "lastModified"];

function invalidFileForm(): never {
  throw new TypeError("Invalid RPC file envelope");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype
  );
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value);

  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

/**
 * Decodes a multipart RPC body into the envelope `{ input }`, each file rebuilt as the
 * runtime's own `File` at its place in `input`.
 *
 * @remarks
 * Internal. The form must be exactly one `envelope` string, then one `file` entry per
 * entry of its `files`, and nothing else. The count is over the entries the host's parser
 * returned: it refuses an expected part that's missing, not broken multipart framing, which
 * is the parser's (Deno returns the complete parts of a truncated body and drops an
 * incomplete trailing one, so a body cut after its last expected part still decodes whole).
 * `envelope` is strict JSON, exactly
 * `{ input, files }`, with `files` a non-empty array of exactly
 * `{ path, name, type, lastModified }`: `name` and `type` strings, `lastModified` a safe
 * integer. Each `path` is relative to `input` (`[]` is `input` itself) and walks own
 * properties of plain objects with string segments and array indexes with integer ones,
 * ending at a `null`. So no path repeats another or passes through one: the first file put
 * at a place makes it a `File`, which no later path can walk into or end at.
 *
 * @param form - The parsed multipart body.
 * @returns The envelope, with its files in place.
 * @throws TypeError, or the SyntaxError of `parseJson`, when the form isn't exactly that.
 */
export function decodeFileForm(form: FormData): { input: unknown } {
  const entries = [...form.entries()];
  const first = entries[0];

  if (first === undefined || first[0] !== "envelope" || typeof first[1] !== "string") {
    return invalidFileForm();
  }

  const envelope = parseJson(first[1]);

  if (
    !isPlainObject(envelope) ||
    !hasExactKeys(envelope, ["input", "files"]) ||
    !Array.isArray(envelope.files) ||
    envelope.files.length === 0 ||
    entries.length !== envelope.files.length + 1
  ) {
    return invalidFileForm();
  }

  const files: unknown[] = envelope.files;
  const result = { input: envelope.input };

  for (let index = 0; index < files.length; index += 1) {
    const metadata = files[index];
    const [field, part] = entries[index + 1];

    if (
      field !== "file" ||
      !(part instanceof File) ||
      !isPlainObject(metadata) ||
      !hasExactKeys(metadata, metadataKeys) ||
      !Array.isArray(metadata.path) ||
      typeof metadata.name !== "string" ||
      typeof metadata.type !== "string" ||
      typeof metadata.lastModified !== "number" ||
      !Number.isSafeInteger(metadata.lastModified)
    ) {
      return invalidFileForm();
    }

    const path: unknown[] = metadata.path;
    let parent: object = result;
    let key: string | number = "input";
    let value: unknown = result.input;

    for (const segment of path) {
      if (Array.isArray(value)) {
        const isIndex =
          typeof segment === "number" &&
          Number.isSafeInteger(segment) &&
          segment >= 0 &&
          segment < value.length;

        if (!isIndex) {
          return invalidFileForm();
        }

        parent = value;
        key = segment;
        value = value[segment];

        continue;
      }

      if (typeof segment !== "string" || !isPlainObject(value) || !Object.hasOwn(value, segment)) {
        return invalidFileForm();
      }

      parent = value;
      key = segment;
      value = Object.getOwnPropertyDescriptor(value, segment)?.value;
    }

    if (value !== null) {
      return invalidFileForm();
    }

    // Defined, not assigned, so a `"__proto__"` key stays data.
    Object.defineProperty(parent, key, {
      value: new File([part], metadata.name, {
        type: metadata.type,
        lastModified: metadata.lastModified,
      }),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return result;
}
