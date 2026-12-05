import type { OrigamiColorSpace } from "./color";
import type { ColorChannels } from "./color-convert";

/** A parsed colour before clamping: its space, three channels in that space's units and alpha. */
export interface ParsedColor {
  readonly space: OrigamiColorSpace;
  readonly channels: ColorChannels;
  readonly alpha: number;
  /** Whether the text gave alpha (`#rgba`, `#rrggbbaa`, `/ alpha` or a fourth legacy argument). */
  readonly hasAlpha: boolean;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/;
// The arguments may span lines; a number needs a digit after its decimal point, as CSS tokenizes it.
const FUNCTION = /^(rgba?|hsla?|hsba?)\(([\s\S]*)\)$/;
const NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/;

/** A plain finite CSS number, or null for any other token (`1e400` overflows, so it's null). */
function numberOf(token: string): number | null {
  if (!NUMBER.test(token)) {
    return null;
  }

  const value = Number(token);

  if (!Number.isFinite(value)) {
    return null;
  }

  return value;
}

/** A CSS percentage's number (`50%` is 50), or null for any other token. */
function percentageOf(token: string): number | null {
  if (!token.endsWith("%")) {
    return null;
  }

  return numberOf(token.slice(0, -1));
}

/** Hue in degrees: a number, or a number with `deg`. */
function hueOf(token: string): number | null {
  if (token.endsWith("deg")) {
    return numberOf(token.slice(0, -3));
  }

  return numberOf(token);
}

/**
 * An RGB channel in 0–255 units: a number, or a percentage of 255, clamped before scaling so
 * 50% is exactly 127.5, 100% exactly 255 and a huge finite percentage doesn't overflow.
 */
function rgbChannelOf(token: string): number | null {
  const percentage = percentageOf(token);

  if (percentage !== null) {
    return (Math.min(Math.max(percentage, 0), 100) / 100) * 255;
  }

  return numberOf(token);
}

/**
 * Saturation, lightness or brightness in 0–100 units: a percentage, or in modern syntax also a
 * bare number.
 */
function percentChannelOf(token: string, legacy: boolean): number | null {
  const percentage = percentageOf(token);

  if (percentage !== null || legacy) {
    return percentage;
  }

  return numberOf(token);
}

/** Alpha in 0–1 units: a number, or a percentage. */
function alphaOf(token: string): number | null {
  const percentage = percentageOf(token);

  if (percentage !== null) {
    return percentage / 100;
  }

  return numberOf(token);
}

/** `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`, already known to match the hex grammar. */
function parseHex(text: string): ParsedColor {
  let digits = text.slice(1);
  const isShort = digits.length <= 4;

  if (isShort) {
    let doubled = "";

    for (const digit of digits) {
      doubled += digit + digit;
    }

    digits = doubled;
  }

  const byte = (index: number): number => Number.parseInt(digits.slice(index, index + 2), 16);
  const hasAlpha = digits.length === 8;
  let alpha = 1;

  if (hasAlpha) {
    alpha = byte(6) / 255;
  }

  return { space: "rgb", channels: [byte(0), byte(2), byte(4)], alpha, hasAlpha };
}

/**
 * The arguments of a colour function: three channels and an optional alpha, in modern
 * space-separated syntax with `/ alpha` or legacy comma-separated syntax.
 */
function argumentsOf(
  body: string,
): { tokens: string[]; alpha: string | null; legacy: boolean } | null {
  if (body.includes(",")) {
    const tokens: string[] = [];

    for (const part of body.split(",")) {
      tokens.push(part.trim());
    }

    if (tokens.length !== 3 && tokens.length !== 4) {
      return null;
    }

    return { tokens: tokens.slice(0, 3), alpha: tokens[3] ?? null, legacy: true };
  }

  const halves = body.split("/");

  if (halves.length > 2) {
    return null;
  }

  const tokens: string[] = [];

  for (const token of halves[0].trim().split(/\s+/)) {
    if (token !== "") {
      tokens.push(token);
    }
  }

  if (tokens.length !== 3) {
    return null;
  }

  if (halves.length === 1) {
    return { tokens, alpha: null, legacy: false };
  }

  return { tokens, alpha: halves[1].trim(), legacy: false };
}

/**
 * Parses hex, `rgb()`, `hsl()` and `hsb()` text (and their `a` aliases), case-insensitively with
 * surrounding whitespace, into unclamped channels; null for anything else.
 */
export function parseColor(input: string): ParsedColor | null {
  const text = input.trim().toLowerCase();

  if (HEX.test(text)) {
    return parseHex(text);
  }

  const match = FUNCTION.exec(text);

  if (match === null) {
    return null;
  }

  const parsed = argumentsOf(match[2]);

  if (parsed === null) {
    return null;
  }

  const { tokens, legacy } = parsed;
  let alpha = 1;

  if (parsed.alpha !== null) {
    const value = alphaOf(parsed.alpha);

    if (value === null) {
      return null;
    }

    alpha = value;
  }

  const name = match[1];
  let space: OrigamiColorSpace;
  let channels: (number | null)[];

  if (name.startsWith("rgb")) {
    let percentages = 0;

    for (const token of tokens) {
      if (token.endsWith("%")) {
        percentages += 1;
      }
    }

    // Legacy comma syntax takes three numbers or three percentages; modern syntax may mix them.
    const isMixed = percentages !== 0 && percentages !== 3;

    if (legacy && isMixed) {
      return null;
    }

    space = "rgb";
    channels = [rgbChannelOf(tokens[0]), rgbChannelOf(tokens[1]), rgbChannelOf(tokens[2])];
  } else {
    space = "hsl";

    if (name.startsWith("hsb")) {
      space = "hsb";
    }

    channels = [
      hueOf(tokens[0]),
      percentChannelOf(tokens[1], legacy),
      percentChannelOf(tokens[2], legacy),
    ];
  }

  const [first, second, third] = channels;

  if (first === null || second === null || third === null) {
    return null;
  }

  return { space, channels: [first, second, third], alpha, hasAlpha: parsed.alpha !== null };
}
