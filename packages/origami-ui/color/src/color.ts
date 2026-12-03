import { convertChannels } from "./color-convert";
import type { ColorChannels } from "./color-convert";
import { parseColor } from "./color-parse";

/**
 * A colour's edit space: `rgb` (red, green, blue), `hsl` (hue, saturation, lightness) or `hsb`
 * (hue, saturation, brightness, also called HSV). All three describe sRGB colours.
 */
export type OrigamiColorSpace = "rgb" | "hsl" | "hsb";

/** A channel of an edit space, or `alpha`, which every space has. */
export type OrigamiColorChannel =
  | "red"
  | "green"
  | "blue"
  | "hue"
  | "saturation"
  | "lightness"
  | "brightness"
  | "alpha";

/**
 * A text format: `hex` (`#rrggbb`, alpha dropped), `hexa` (`#rrggbbaa`), `rgb`, `hsl` (CSS
 * modern syntax) or `hsb` (the same shape, not CSS).
 */
export type OrigamiColorFormat = "hex" | "hexa" | "rgb" | "hsl" | "hsb";

/** A channel's range and step, as the colour parts use them. */
export interface OrigamiColorRange {
  /** The lowest value. */
  readonly min: number;
  /** The highest value. */
  readonly max: number;
  /** The distance between values keys move by. */
  readonly step: number;
}

type SpaceChannels = readonly [OrigamiColorChannel, OrigamiColorChannel, OrigamiColorChannel];

const SPACE_CHANNELS: Readonly<Record<OrigamiColorSpace, SpaceChannels>> = {
  rgb: Object.freeze(["red", "green", "blue"]),
  hsl: Object.freeze(["hue", "saturation", "lightness"]),
  hsb: Object.freeze(["hue", "saturation", "brightness"]),
};

const RANGES: Readonly<Record<OrigamiColorChannel, OrigamiColorRange>> = {
  red: Object.freeze({ min: 0, max: 255, step: 1 }),
  green: Object.freeze({ min: 0, max: 255, step: 1 }),
  blue: Object.freeze({ min: 0, max: 255, step: 1 }),
  hue: Object.freeze({ min: 0, max: 360, step: 1 }),
  saturation: Object.freeze({ min: 0, max: 100, step: 1 }),
  lightness: Object.freeze({ min: 0, max: 100, step: 1 }),
  brightness: Object.freeze({ min: 0, max: 100, step: 1 }),
  alpha: Object.freeze({ min: 0, max: 1, step: 0.01 }),
};

/** Clamps a finite channel into its range, wrapping hue modulo 360 with 360 itself kept. */
function normalize(channel: OrigamiColorChannel, value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`OrigamiColor: ${channel} must be a finite number, got ${value}`);
  }

  const { min, max } = RANGES[channel];
  const isHueOutside = channel === "hue" && (value < 0 || value > 360);

  if (isHueOutside) {
    return ((value % 360) + 360) % 360;
  }

  return Math.min(Math.max(value, min), max);
}

/**
 * A channel rounded to a whole unit, after snapping away floating-point noise from conversion,
 * so `hsl(210 80% 50%)`'s red, 25.499999999999996 in binary, rounds as the exact 25.5 does.
 */
function whole(value: number): number {
  return Math.round(Number(value.toFixed(9)));
}

/** Two-digit lowercase hex of a 0–255 channel, rounded. */
function hexByte(value: number): string {
  return whole(value).toString(16).padStart(2, "0");
}

/** Alpha with at most two decimals, as text. */
function alphaText(alpha: number): string {
  return String(Math.round(alpha * 100) / 100);
}

/**
 * An immutable sRGB colour with alpha, kept in the edit space it was created or last converted
 * in. HSL and HSB colours keep hue and saturation where they're powerless (hue at grey, any
 * channel at black), so a picker edited through black keeps its hue; RGB keeps none. Channels are
 * stored unrounded; text formats round.
 *
 * Create one with `parse()`, `rgb()`, `hsl()` or `hsb()`; derive others with `with()` and
 * `to()`. `equals()` compares the 8-bit RGBA a colour renders as.
 *
 * @example
 * ```ts
 * const brand = OrigamiColor.parse("#3366ff");
 * const muted = OrigamiColor.hsb(220, 30, 60, 0.8);
 * brand?.to("hsb").with("brightness", 0).with("hue", 210).with("brightness", 80).get("hue"); // 210
 * ```
 */
export class OrigamiColor {
  /** The edit space the channels are kept in. */
  readonly space: OrigamiColorSpace;

  readonly #channels: ColorChannels;
  readonly #alpha: number;

  private constructor(space: OrigamiColorSpace, channels: ColorChannels, alpha: number) {
    const [first, second, third] = SPACE_CHANNELS[space];

    this.space = space;
    this.#channels = [
      normalize(first, channels[0]),
      normalize(second, channels[1]),
      normalize(third, channels[2]),
    ];
    this.#alpha = normalize("alpha", alpha);
    Object.freeze(this);
  }

  /**
   * Parses colour text, case-insensitively and with surrounding whitespace: `#rgb`, `#rgba`,
   * `#rrggbb`, `#rrggbbaa`, and `rgb()`/`rgba()`, `hsl()`/`hsla()` and `hsb()`/`hsba()` in modern
   * (`hsl(225 100% 60% / 0.5)`) or legacy comma syntax, across lines too. RGB channels are
   * numbers or percentages (in legacy syntax all three the same kind), hue a number or `deg`,
   * saturation, lightness and brightness percentages (bare numbers too in modern syntax) and
   * alpha a number or percentage. Numbers are CSS numbers (`.5`, `1e2`, not `2.`); `none`, other
   * angle units and other functions aren't accepted. Out-of-range numbers clamp, as in CSS.
   * @param text - The text to parse.
   * @returns The colour, in `rgb` space for hex and `rgb()` and in the function's space
   *   otherwise; null for anything else, named colours included.
   */
  static parse(text: string): OrigamiColor | null {
    const parsed = parseColor(text);

    if (parsed === null) {
      return null;
    }

    return new OrigamiColor(parsed.space, parsed.channels, parsed.alpha);
  }

  /**
   * An RGB colour. Channels clamp into 0–255 and alpha into 0–1.
   * @throws RangeError - when a channel isn't a finite number.
   */
  static rgb(red: number, green: number, blue: number, alpha = 1): OrigamiColor {
    return new OrigamiColor("rgb", [red, green, blue], alpha);
  }

  /**
   * An HSL colour. Hue outside 0–360 wraps; saturation and lightness clamp into 0–100 and alpha
   * into 0–1.
   * @throws RangeError - when a channel isn't a finite number.
   */
  static hsl(hue: number, saturation: number, lightness: number, alpha = 1): OrigamiColor {
    return new OrigamiColor("hsl", [hue, saturation, lightness], alpha);
  }

  /**
   * An HSB (HSV) colour. Hue outside 0–360 wraps; saturation and brightness clamp into 0–100 and
   * alpha into 0–1.
   * @throws RangeError - when a channel isn't a finite number.
   */
  static hsb(hue: number, saturation: number, brightness: number, alpha = 1): OrigamiColor {
    return new OrigamiColor("hsb", [hue, saturation, brightness], alpha);
  }

  /**
   * The channels of a space, in order, without alpha.
   * @param space - The edit space.
   * @returns A frozen list, such as `["hue", "saturation", "lightness"]` for `hsl`.
   */
  static channels(space: OrigamiColorSpace): readonly OrigamiColorChannel[] {
    return SPACE_CHANNELS[space];
  }

  /**
   * A channel's range and step: 0–255 by 1 for red, green and blue, 0–360 by 1 for hue, 0–100 by
   * 1 for saturation, lightness and brightness, and 0–1 by 0.01 for alpha.
   * @param channel - The channel.
   * @returns A frozen range.
   */
  static range(channel: OrigamiColorChannel): OrigamiColorRange {
    return RANGES[channel];
  }

  /**
   * Whether two colours render as the same 8-bit RGBA, also for nulls: two nulls are equal, a
   * null and a colour aren't.
   */
  static equals(a: OrigamiColor | null, b: OrigamiColor | null): boolean {
    if (a === null || b === null) {
      return a === b;
    }

    return a.equals(b);
  }

  /**
   * A channel's stored value, unrounded.
   * @param channel - A channel of this colour's space, or `alpha`.
   * @throws RangeError - when the channel isn't in this colour's space: convert first, as in
   *   `color.to("hsl").get("saturation")`.
   */
  get(channel: OrigamiColorChannel): number {
    if (channel === "alpha") {
      return this.#alpha;
    }

    return this.#channels[this.#indexOf(channel)];
  }

  /**
   * A copy with one channel replaced, in the same space, clamped or wrapped as the factories do.
   * @param channel - A channel of this colour's space, or `alpha`.
   * @param value - The new value.
   * @throws RangeError - when the channel isn't in this colour's space, or the value isn't finite.
   */
  with(channel: OrigamiColorChannel, value: number): OrigamiColor {
    if (channel === "alpha") {
      return new OrigamiColor(this.space, this.#channels, value);
    }

    const channels: [number, number, number] = [...this.#channels];

    channels[this.#indexOf(channel)] = value;

    return new OrigamiColor(this.space, channels, this.#alpha);
  }

  /**
   * The same colour in another edit space, or this colour when it's already there. HSL and HSB
   * convert directly, keeping hue and, where the target's saturation is powerless, saturation.
   * Converting from RGB gives a grey hue 0 and saturation 0.
   * @param space - The target space.
   */
  to(space: OrigamiColorSpace): OrigamiColor {
    if (space === this.space) {
      return this;
    }

    return new OrigamiColor(space, convertChannels(this.#channels, this.space, space), this.#alpha);
  }

  /**
   * Colour text: `hex` (`#3366ff`, alpha dropped), `hexa` (`#3366ffcc`), `rgb`
   * (`rgb(51 102 255 / 0.8)`), `hsl` (`hsl(225 100% 60%)`) or `hsb` (`hsb(225 80% 100%)`, not
   * CSS). Channels round to whole units and alpha to two decimals; the `/ alpha` part appears
   * only below 1.
   * @param format - The format; default `hexa`.
   */
  toString(format: OrigamiColorFormat = "hexa"): string {
    if (format === "hex" || format === "hexa") {
      const [red, green, blue] = this.to("rgb").#channels;
      let text = `#${hexByte(red)}${hexByte(green)}${hexByte(blue)}`;

      if (format === "hexa") {
        text += hexByte(this.#alpha * 255);
      }

      return text;
    }

    const [first, second, third] = this.to(format).#channels;
    const alpha = alphaText(this.#alpha);
    let suffix = "";

    if (alpha !== "1") {
      suffix = ` / ${alpha}`;
    }

    if (format === "rgb") {
      return `rgb(${whole(first)} ${whole(second)} ${whole(third)}${suffix})`;
    }

    return `${format}(${whole(first)} ${whole(second)}% ${whole(third)}%${suffix})`;
  }

  /**
   * Whether the other colour renders as the same 8-bit RGBA, whatever the spaces: `#3366ff`
   * equals `rgb(51 102 255)` and `hsl(225 100% 60%)`.
   * @param other - The colour to compare, or null, which equals no colour.
   */
  equals(other: OrigamiColor | null): boolean {
    if (other === null) {
      return false;
    }

    return this.toString("hexa") === other.toString("hexa");
  }

  /** The index of a channel in this colour's space, or a RangeError naming both. */
  #indexOf(channel: OrigamiColorChannel): number {
    const index = SPACE_CHANNELS[this.space].indexOf(channel);

    if (index === -1) {
      throw new RangeError(`OrigamiColor: ${channel} is not an ${this.space} channel`);
    }

    return index;
  }
}

/**
 * Whether two values are the same stored state: both null, or the same space with every channel
 * and alpha `===`. Unlike `equals`, hue 0 and hue 1 at black differ, so the owner's write guard
 * admits them.
 */
export function identicalColors(a: OrigamiColor | null, b: OrigamiColor | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }

  if (a.space !== b.space || a.get("alpha") !== b.get("alpha")) {
    return false;
  }

  for (const channel of SPACE_CHANNELS[a.space]) {
    if (a.get(channel) !== b.get(channel)) {
      return false;
    }
  }

  return true;
}
