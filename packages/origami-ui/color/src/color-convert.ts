import type { OrigamiColorSpace } from "./color";

/** A colour's three channels in its space's units: 0–255 for RGB, hue 0–360 and 0–100 otherwise. */
export type ColorChannels = readonly [number, number, number];

/** Hue in degrees from RGB fractions, 0 for greys, as CSS Color 4's sample code computes it. */
function hueOf(red: number, green: number, blue: number, max: number, delta: number): number {
  if (delta === 0) {
    return 0;
  }

  let sector: number;

  if (max === red) {
    sector = (green - blue) / delta;

    if (green < blue) {
      sector += 6;
    }
  } else if (max === green) {
    sector = (blue - red) / delta + 2;
  } else {
    sector = (red - green) / delta + 4;
  }

  return sector * 60;
}

/** RGB to HSL with CSS Color 4's `rgbToHsl` formulas; greys and black get hue 0 and saturation 0. */
function rgbToHsl([red, green, blue]: ColorChannels): ColorChannels {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const lightness = (max + min) / 2;
  const isPowerless = lightness === 0 || lightness === 1 || delta === 0;
  let saturation = 0;

  if (!isPowerless) {
    saturation = (max - lightness) / Math.min(lightness, 1 - lightness);
  }

  return [hueOf(r, g, b, max, delta), saturation * 100, lightness * 100];
}

/** HSL to RGB with CSS Color 4's `hslToRgb` formulas. */
function hslToRgb([hue, saturation, lightness]: ColorChannels): ColorChannels {
  const s = saturation / 100;
  const l = lightness / 100;
  const chroma = s * Math.min(l, 1 - l);
  const channel = (n: number): number => {
    const k = (n + hue / 30) % 12;

    return (l - chroma * Math.max(Math.min(k - 3, 9 - k, 1), -1)) * 255;
  };

  return [channel(0), channel(8), channel(4)];
}

/** RGB to HSB (HSV); greys get hue 0 and saturation 0, black also brightness 0. */
function rgbToHsb([red, green, blue]: ColorChannels): ColorChannels {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let saturation = 0;

  if (max !== 0) {
    saturation = delta / max;
  }

  return [hueOf(r, g, b, max, delta), saturation * 100, max * 100];
}

/** HSB (HSV) to RGB with the standard hexcone formulas. */
function hsbToRgb([hue, saturation, brightness]: ColorChannels): ColorChannels {
  const s = saturation / 100;
  const v = brightness / 100;
  const channel = (n: number): number => {
    const k = (n + hue / 60) % 6;

    return (v - v * s * Math.max(Math.min(k, 4 - k, 1), 0)) * 255;
  };

  return [channel(5), channel(3), channel(1)];
}

/**
 * HSB to HSL directly, keeping hue. Where HSL saturation is powerless (lightness 0 or 100), the
 * HSB saturation is kept, so HSB black converts to HSL and back unchanged.
 */
function hsbToHsl([hue, saturation, brightness]: ColorChannels): ColorChannels {
  const s = saturation / 100;
  const v = brightness / 100;
  const lightness = v * (1 - s / 2);
  const isPowerless = lightness === 0 || lightness === 1;

  if (isPowerless) {
    return [hue, saturation, lightness * 100];
  }

  return [hue, ((v - lightness) / Math.min(lightness, 1 - lightness)) * 100, lightness * 100];
}

/**
 * HSL to HSB directly, keeping hue. Where HSB saturation is powerless (brightness 0), the HSL
 * saturation is kept, so HSL black converts to HSB and back unchanged.
 */
function hslToHsb([hue, saturation, lightness]: ColorChannels): ColorChannels {
  const s = saturation / 100;
  const l = lightness / 100;
  const brightness = l + s * Math.min(l, 1 - l);

  if (brightness === 0) {
    return [hue, saturation, 0];
  }

  return [hue, 2 * (1 - l / brightness) * 100, brightness * 100];
}

/**
 * Converts channels from one space to another. HSL and HSB convert directly, keeping hue; RGB
 * has no hue memory, so a grey converted from RGB gets hue 0.
 */
export function convertChannels(
  channels: ColorChannels,
  from: OrigamiColorSpace,
  to: OrigamiColorSpace,
): ColorChannels {
  if (from === to) {
    return channels;
  }

  if (from === "hsb" && to === "hsl") {
    return hsbToHsl(channels);
  }

  if (from === "hsl" && to === "hsb") {
    return hslToHsb(channels);
  }

  if (from === "rgb") {
    if (to === "hsl") {
      return rgbToHsl(channels);
    }

    return rgbToHsb(channels);
  }

  if (from === "hsl") {
    return hslToRgb(channels);
  }

  return hsbToRgb(channels);
}
