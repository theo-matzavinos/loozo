import { OrigamiColor } from "./color";

/**
 * A colour input's transform: a colour as it is, or text parsed with `OrigamiColor.parse`.
 * @throws TypeError - for text that doesn't parse, naming the part.
 */
export function colorInput(part: string, value: OrigamiColor | string): OrigamiColor {
  if (value instanceof OrigamiColor) {
    return value;
  }

  const parsed = OrigamiColor.parse(value);

  if (parsed === null) {
    throw new TypeError(`${part}: "${value}" is not a colour OrigamiColor.parse accepts`);
  }

  return parsed;
}
