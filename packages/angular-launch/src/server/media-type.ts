// RFC 9110 §5.6.2 tchar.
const tokenCharacters = new Set(
  "!#$%&'*+-.^_`|~0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ",
);

function isWhitespace(character: string | undefined): boolean {
  return character === " " || character === "\t";
}

// The index after the token starting at `from`; `from` itself when there's none.
function tokenEnd(value: string, from: number): number {
  let index = from;

  while (index < value.length && tokenCharacters.has(value[index])) {
    index += 1;
  }

  return index;
}

// RFC 9110 §5.6.4 qdtext and the second character of a quoted-pair, as code points: HTAB, SP,
// VCHAR and obs-text, without `"` and `\` for qdtext.
function isQuotedText(code: number): boolean {
  return code === 0x09 || (code >= 0x20 && code <= 0x7e) || (code >= 0x80 && code <= 0xff);
}

// The index after the quoted-string starting at `from`, or -1 when there's none.
function quotedStringEnd(value: string, from: number): number {
  if (value[from] !== '"') {
    return -1;
  }

  let index = from + 1;

  while (index < value.length) {
    const character = value[index];

    if (character === '"') {
      return index + 1;
    }

    if (character === "\\") {
      const isPair = index + 1 < value.length && isQuotedText(value.charCodeAt(index + 1));

      if (!isPair) {
        return -1;
      }

      index += 2;
    } else if (isQuotedText(value.charCodeAt(index))) {
      index += 1;
    } else {
      return -1;
    }
  }

  return -1;
}

/**
 * Whether `value` is exactly one RFC 9110 §8.3.1 `media-type`:
 * `type "/" subtype *( OWS ";" OWS [ parameter ] )`, a parameter being `token "=" ( token /
 * quoted-string )`.
 *
 * @remarks
 * One left-to-right pass, so it takes time linear in `value`'s length whatever it holds: OWS
 * can't contain `;`, so splitting the whitespace between two semicolons differently never changes
 * the answer.
 *
 * @param value - The candidate, such as a `Blob`'s `type`.
 * @returns `true` for one valid media type.
 */
export function isMediaType(value: string): boolean {
  const typeEnd = tokenEnd(value, 0);

  if (typeEnd === 0 || value[typeEnd] !== "/") {
    return false;
  }

  const subtypeEnd = tokenEnd(value, typeEnd + 1);

  if (subtypeEnd === typeEnd + 1) {
    return false;
  }

  let index = subtypeEnd;

  while (index < value.length) {
    while (isWhitespace(value[index])) {
      index += 1;
    }

    if (value[index] !== ";") {
      return false;
    }

    index += 1;

    while (isWhitespace(value[index])) {
      index += 1;
    }

    // An empty parameter slot: the value ends, or the next slot's OWS or `;` follows.
    const isEmptySlot = index === value.length || value[index] === ";";

    if (isEmptySlot) {
      continue;
    }

    const nameEnd = tokenEnd(value, index);

    if (nameEnd === index || value[nameEnd] !== "=") {
      return false;
    }

    const valueStart = nameEnd + 1;
    let valueEnd = tokenEnd(value, valueStart);

    if (valueEnd === valueStart) {
      valueEnd = quotedStringEnd(value, valueStart);
    }

    if (valueEnd === -1) {
      return false;
    }

    index = valueEnd;
  }

  return true;
}
