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
 * The metadata of `file` in the domain a browser's `File` holds: `lastModified` is a WebIDL
 * `long long`, so a nonfinite value becomes 0 and a fraction is truncated, as a browser's
 * `File` constructor does (Node's and workerd's keep fractions).
 *
 * @throws TypeError when `lastModified` is outside the safe integers.
 */
export function fileMetadata(file: File): FileMetadata {
  let lastModified = 0;

  if (Number.isFinite(file.lastModified)) {
    // `+ 0` turns a truncated `-0` into `0`.
    lastModified = Math.trunc(file.lastModified) + 0;
  }

  if (!Number.isSafeInteger(lastModified)) {
    throw new TypeError("RPC file timestamps must be safe integers");
  }

  return { name: file.name, type: file.type, lastModified };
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
 * (subclasses included) becomes a base `File` with the same bytes and {@link fileMetadata},
 * so an own property or subclass member a caller attached is gone, as it would be on the wire.
 *
 * @returns The copy, and whether it holds a `File`.
 * @throws TypeError when the envelope isn't strict JSON with `File` leaves.
 */
export function normalizeEnvelope(envelope: unknown): { value: unknown; hasFiles: boolean } {
  let hasFiles = false;
  const value = visitJson(envelope, (file) => {
    hasFiles = true;

    const { name, type, lastModified } = fileMetadata(file);

    return new File([file], name, { type, lastModified });
  });

  return { value, hasFiles };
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
