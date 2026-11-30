// Structural DTO compatibility, without requiring interface index signatures.
// Keep the original inferred type; this shape is only a compile-time constraint.
/**
 * The strict JSON shape of `Value`: `never` wherever `Value` isn't strict JSON.
 *
 * @remarks
 * Procedure inputs, results and error data must satisfy it. Functions become `never`;
 * arrays and objects are checked element by element.
 *
 * @typeParam Value - The type to check.
 */
export type JsonShape<Value> = Value extends null | boolean | number | string
  ? Value
  : Value extends (...args: never[]) => unknown
    ? never
    : Value extends readonly (infer Element)[]
      ? readonly JsonShape<Element>[]
      : Value extends object
        ? {
            readonly [Key in keyof Value]-?: Key extends string | number
              ? JsonShape<Value[Key]>
              : never;
          }
        : never;

/** Where a `File` sits in a value: property names and array indexes, outermost first. */
export type FilePath = readonly (string | number)[];

/** Replaces one `File` leaf of a walked value, given where it sits. */
type FileLeaf = (file: File, path: FilePath) => unknown;

/** A file's metadata as the wire carries it. */
export interface FileMetadata {
  readonly name: string;
  readonly type: string;
  readonly lastModified: number;
}

/**
 * The metadata of `file` in the domain a browser's `File` holds, read through the native
 * `File` and `Blob` accessors (never an instance's or subclass's own): `lastModified` is a
 * WebIDL `long long`, so a nonfinite value becomes 0 and a fraction is truncated, as a
 * browser's `File` constructor does (Node's and workerd's keep fractions). It never throws:
 * a timestamp still outside the safe integers is returned as it is, for the server to refuse
 * (the wire carries safe integers only).
 */
export function fileMetadata(file: File): FileMetadata {
  // The platform's accessors, with `file` as the receiver: an own property or a subclass's
  // override of them is never looked at.
  const name = String(Reflect.get(File.prototype, "name", file));
  const type = String(Reflect.get(Blob.prototype, "type", file));
  const timestamp = Number(Reflect.get(File.prototype, "lastModified", file));
  let lastModified = 0;

  if (Number.isFinite(timestamp)) {
    // `+ 0` turns a truncated `-0` into `0`.
    lastModified = Math.trunc(timestamp) + 0;
  }

  return { name, type, lastModified };
}

/**
 * A base `File` with `file`'s bytes and the given metadata, cut by the platform from the file's
 * own data: the native `slice` reads neither an own nor a subclass's `size` or `type`, and the
 * copy is what a `File` constructor or `FormData` reads from then on.
 */
export function nativeFile(file: File, { name, type, lastModified }: FileMetadata): File {
  const bytes = Blob.prototype.slice.call(file);

  return new File([bytes], name, { type, lastModified });
}

// Deliberately strict wire subset: no toJSON hooks, Date, undefined, holes,
// nonfinite numbers, symbols, cycles or custom prototypes on either transport.
// With `file`, each `File` leaf is written as what `file` returns for it, in the same walk.
export function serializeJson(value: unknown, { file }: { file?: FileLeaf } = {}): string {
  return JSON.stringify(visitJson(value, file));
}

/**
 * Copies a call's envelope across the strict JSON boundary both transports share, keeping
 * `File` leaves.
 *
 * @remarks
 * The copy is what `JSON.parse(serializeJson(envelope))` returns, except that each `File`
 * (subclasses included) becomes a base `File` with its native bytes and {@link fileMetadata}
 * ({@link nativeFile}),
 * so an own property or subclass member a caller attached is gone, as it would be on the wire.
 * A `File` whose timestamp is outside the safe integers, which the wire can't carry, isn't
 * rebuilt: it's reported, for the caller to refuse as the HTTP decoder does.
 *
 * @returns The copy, whether it holds a `File`, and whether every `File` has a timestamp the
 * wire carries.
 * @throws TypeError when the envelope isn't strict JSON with `File` leaves.
 */
export function normalizeEnvelope(envelope: unknown): {
  value: unknown;
  hasFiles: boolean;
  hasUnsafeTimestamp: boolean;
} {
  let hasFiles = false;
  let hasUnsafeTimestamp = false;
  const value = visitJson(envelope, (file) => {
    hasFiles = true;

    const metadata = fileMetadata(file);

    if (!Number.isSafeInteger(metadata.lastModified)) {
      hasUnsafeTimestamp = true;

      return null;
    }

    return nativeFile(file, metadata);
  });

  return { value, hasFiles, hasUnsafeTimestamp };
}

// Checks `value` through its property descriptors, so getters are never called. Without
// `file` it returns `value` itself; with it, a plain copy whose `File` leaves are replaced.
function visitJson(value: unknown, file: FileLeaf | undefined): unknown {
  const active = new Set<object>();
  const path: (string | number)[] = [];

  function descend(segment: string | number, child: unknown): unknown {
    path.push(segment);

    const result = visit(child);

    path.pop();

    return result;
  }

  function visit(current: unknown): unknown {
    if (current === null || typeof current === "string" || typeof current === "boolean") {
      return current;
    }

    if (typeof current === "number" && Number.isFinite(current)) {
      // JSON has no negative zero.
      return current + 0;
    }

    if (typeof current !== "object" || current === null || active.has(current)) {
      throw new TypeError("RPC values must be strict JSON");
    }

    const isFile = file !== undefined && typeof File !== "undefined" && current instanceof File;

    if (isFile) {
      return file(current, path.slice());
    }

    active.add(current);

    // Only a walk that replaces files needs the copy.
    const copying = file !== undefined;
    let copy: unknown = current;

    if (Array.isArray(current)) {
      if (Object.getPrototypeOf(current) !== Array.prototype) {
        throw new TypeError("RPC arrays must have a plain prototype");
      }

      const items: unknown[] = [];

      for (let index = 0; index < current.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(current, index);

        if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) {
          throw new TypeError("RPC arrays require dense data properties");
        }

        const item = descend(index, descriptor.value);

        if (copying) {
          items.push(item);
        }
      }

      if (Reflect.ownKeys(current).length !== current.length + 1) {
        throw new TypeError("RPC arrays cannot have extra properties");
      }

      if (copying) {
        copy = items;
      }
    } else {
      if (
        Object.getPrototypeOf(current) !== Object.prototype &&
        Object.getPrototypeOf(current) !== null
      ) {
        throw new TypeError("RPC objects must have a plain prototype");
      }

      const object = {};

      for (const key of Reflect.ownKeys(current)) {
        const descriptor = Object.getOwnPropertyDescriptor(current, key)!;

        if (typeof key !== "string" || !descriptor.enumerable || !("value" in descriptor)) {
          throw new TypeError("RPC objects require enumerable string data properties");
        }

        const item = descend(key, descriptor.value);

        if (copying) {
          // Defined, not assigned, so a `"__proto__"` key stays data.
          Object.defineProperty(object, key, {
            value: item,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
      }

      if (copying) {
        copy = object;
      }
    }

    active.delete(current);

    return copy;
  }

  return visit(value);
}

/**
 * Parses JSON text that must hold strict JSON: what `JSON.parse` accepts, without the
 * nonfinite numbers it makes of overflowing literals such as `1e400`.
 *
 * @param text - The JSON text.
 * @returns The parsed value.
 * @throws SyntaxError when `text` isn't JSON, and TypeError when it holds a nonfinite number.
 */
export function parseJson(text: string): unknown {
  const value: unknown = JSON.parse(text);
  const pending: unknown[] = [value];

  while (pending.length > 0) {
    const current = pending.pop();

    if (typeof current === "number" && !Number.isFinite(current)) {
      throw new TypeError("RPC values must be strict JSON");
    }

    if (typeof current === "object" && current !== null) {
      for (const item of Object.values(current)) {
        pending.push(item);
      }
    }
  }

  return value;
}
