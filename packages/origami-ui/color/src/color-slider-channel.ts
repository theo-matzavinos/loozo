import { OrigamiColor } from "./color";
import type { OrigamiColorChannel, OrigamiColorSpace } from "./color";

/** The fixed full-saturation rainbow a hue strip shows, whatever the colour. */
const HUE_STOPS = [0, 60, 120, 180, 240, 300, 360].map((hue) => `hsl(${hue} 100% 50%)`).join(", ");

/**
 * The space a channel slider edits in when `space` isn't set: `rgb` for red, green and blue,
 * `hsl` for lightness and `hsb` for hue, saturation, brightness and alpha.
 */
export function defaultSpace(channel: OrigamiColorChannel): OrigamiColorSpace {
  if (channel === "red" || channel === "green" || channel === "blue") {
    return "rgb";
  }

  if (channel === "lightness") {
    return "hsl";
  }

  return "hsb";
}

/**
 * The slider's effective space: `space`, or the channel's default.
 * @throws RangeError - when the channel isn't in `space`, such as hue in `rgb`; alpha is in
 *   every space.
 */
export function sliderSpace(
  channel: OrigamiColorChannel,
  space: OrigamiColorSpace | undefined,
): OrigamiColorSpace {
  if (space === undefined) {
    return defaultSpace(channel);
  }

  const isCompatible = channel === "alpha" || OrigamiColor.channels(space).includes(channel);

  if (!isCompatible) {
    throw new RangeError(
      `ogColorSlider: channel "${channel}" is not in space "${space}"; ` +
        `use ${defaultSpace(channel)} or leave space unset`,
    );
  }

  return space;
}

/**
 * The space a channel slider writes in, so an edit converts the colour only when it must: alpha
 * in the colour's own space; hue in the colour's space when it's HSL or HSB, whose hue is the
 * same; every other channel in the slider's space. With a null value, the slider's space.
 */
export function writeSpace(
  color: OrigamiColor | null,
  channel: OrigamiColorChannel,
  space: OrigamiColorSpace,
): OrigamiColorSpace {
  if (color === null) {
    return space;
  }

  const hasSameHue = channel === "hue" && color.space !== "rgb";

  if (channel === "alpha" || hasSameHue) {
    return color.space;
  }

  return space;
}

/**
 * The gradient stops along a channel, as CSS colour text to interpolate `in srgb`: a fixed
 * rainbow for hue; transparent to opaque for alpha; otherwise the colour with the channel at its
 * minimum and maximum, with a midpoint for HSL lightness, whose path through sRGB bends at 50%.
 * Every other channel's path is a straight line in sRGB, so two stops are exact.
 * @param color - The colour in the slider's write space.
 */
export function sliderStops(color: OrigamiColor, channel: OrigamiColorChannel): string {
  if (channel === "hue") {
    return HUE_STOPS;
  }

  const { min, max } = OrigamiColor.range(channel);
  const stops = [color.with(channel, min)];

  if (channel === "lightness") {
    stops.push(color.with(channel, (min + max) / 2));
  }

  stops.push(color.with(channel, max));

  return stops.map((stop) => stop.toString("rgb")).join(", ");
}

/** How far a converted channel may sit from a stop and still be that stop: floating error only. */
const STOP_TOLERANCE = 1e-9;

/**
 * A converted channel value as the slider's Thumb takes it: the nearest stop of the channel's
 * grid when the value is within floating error of it, otherwise the value itself. Converting
 * between spaces leaves a value such as hue `210.00000000000003`, which the Slider reads as just
 * past 210, so one arrow key would only reach 210. The stop is written as the Slider writes its
 * own, rounded to the step's decimals. Only for converted values: a value the consumer stored in
 * the write space, such as alpha `0.9999999995`, is exact, so End still writes 1.
 */
export function channelOnGrid(value: number, channel: OrigamiColorChannel): number {
  const { step } = OrigamiColor.range(channel);
  const decimals = String(step).split(".")[1]?.length ?? 0;
  const stop = Number((Math.round(value / step) * step).toFixed(decimals));
  const isFloatingError = Math.abs(value - stop) <= STOP_TOLERANCE;

  if (isFloatingError) {
    return stop;
  }

  return value;
}

/**
 * The default `aria-valuetext` of a channel value in a locale: hue in degrees (`210°`),
 * saturation, lightness, brightness and alpha as percentages (`50%`) and red, green and blue as
 * whole numbers.
 */
export function channelValueText(
  value: number,
  channel: OrigamiColorChannel,
  locale: string,
): string {
  if (channel === "hue") {
    const format = new Intl.NumberFormat(locale, {
      style: "unit",
      unit: "degree",
      unitDisplay: "narrow",
      maximumFractionDigits: 0,
    });

    return format.format(value);
  }

  if (channel === "red" || channel === "green" || channel === "blue") {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
  }

  let fraction = value / 100;

  if (channel === "alpha") {
    fraction = value;
  }

  const format = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });

  return format.format(fraction);
}
