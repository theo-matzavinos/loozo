import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// CP1–CP4 in Node: the colour value model through its framework-free sources. The sources import
// each other without an extension, as the library build resolves them; Node needs `.ts` added.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("./color-") && !specifier.endsWith(".ts")) {
      return nextResolve(`${specifier}.ts`, context);
    }

    if (specifier === "./color") {
      return nextResolve("./color.ts", context);
    }

    return nextResolve(specifier, context);
  },
});

const { OrigamiColor, identicalColors } = await import(
  pathToFileURL(resolve("color/src/color.ts")).href
);

/** The space and rounded channels and alpha of a colour, for comparisons. */
function shape(color) {
  const channels = [];

  for (const channel of OrigamiColor.channels(color.space)) {
    channels.push(Math.round(color.get(channel) * 1000) / 1000);
  }

  return [color.space, ...channels, Math.round(color.get("alpha") * 1000) / 1000];
}

// CP1: the grammar. Every accepted spelling, its space and its channels; everything else null.
{
  const accepted = [
    ["#36f", ["rgb", 51, 102, 255, 1]],
    ["#36fc", ["rgb", 51, 102, 255, 0.8]],
    ["#3366ff", ["rgb", 51, 102, 255, 1]],
    ["#3366FFCC", ["rgb", 51, 102, 255, 0.8]],
    ["  #3366ff\n", ["rgb", 51, 102, 255, 1]],
    ["rgb(51 102 255)", ["rgb", 51, 102, 255, 1]],
    ["RGB(51 102 255 / 0.8)", ["rgb", 51, 102, 255, 0.8]],
    ["rgb(51 102 255 / 80%)", ["rgb", 51, 102, 255, 0.8]],
    ["rgb(20% 40% 100%)", ["rgb", 51, 102, 255, 1]],
    ["rgba(51, 102, 255, 0.8)", ["rgb", 51, 102, 255, 0.8]],
    ["rgb(51,102,255)", ["rgb", 51, 102, 255, 1]],
    ["rgba(51 102 255)", ["rgb", 51, 102, 255, 1]],
    ["rgb(300 -5 1e2)", ["rgb", 255, 0, 100, 1]],
    ["rgb(.5 +1 2.0)", ["rgb", 0.5, 1, 2, 1]],
    ["rgb(255\n 0\r\n\t0)", ["rgb", 255, 0, 0, 1]],
    ["rgb(\n  51,\n  102,\n  255\n)", ["rgb", 51, 102, 255, 1]],
    ["rgb(255 0% 0)", ["rgb", 255, 0, 0, 1]],
    ["rgb(1e308% -1e308% 0)", ["rgb", 255, 0, 0, 1]],
    ["hsl(225 100% 60%)", ["hsl", 225, 100, 60, 1]],
    ["hsl(225deg 100 60 / .5)", ["hsl", 225, 100, 60, 0.5]],
    ["hsla(225, 100%, 60%, 0.5)", ["hsl", 225, 100, 60, 0.5]],
    ["hsl(-90 50% 50%)", ["hsl", 270, 50, 50, 1]],
    ["hsl(360 50% 50%)", ["hsl", 360, 50, 50, 1]],
    ["hsl(450 150% -10%)", ["hsl", 90, 100, 0, 1]],
    ["hsb(225 80% 100%)", ["hsb", 225, 80, 100, 1]],
    ["hsba(225, 80%, 100%, 20%)", ["hsb", 225, 80, 100, 0.2]],
    ["hsb(225 80 100 / 2)", ["hsb", 225, 80, 100, 1]],
  ];

  for (const [text, expected] of accepted) {
    const color = OrigamiColor.parse(text);

    assert.notEqual(color, null, text);
    assert.deepEqual(shape(color), expected, text);
  }

  const rejected = [
    "",
    "#",
    "#12",
    "#12345",
    "#1234567",
    "#ggg",
    "3366ff",
    "red",
    "transparent",
    "rgb(51 102)",
    "rgb(51 102 255 0.5)",
    "rgb(51, 102 255)",
    "rgb(51 102 255 / 0.5 / 1)",
    "rgb(51, 102, 255, 0.5, 1)",
    "rgb(51 102 255 /)",
    "rgb(none 102 255)",
    "rgb(1e400 0 0)",
    "rgb(51px 102 255)",
    "rgb(255, 0%, 0)",
    "rgb(50%, 50, 50%)",
    "rgb(2. 0 0)",
    "rgb(1. 0 0 / 1.)",
    "hsl(225 100% 60%",
    "hsl(225, 100, 60)",
    "hsl(225rad 100% 60%)",
    "hsv(225 80% 100%)",
    "oklch(0.6 0.2 260)",
    "rgb (51 102 255)",
  ];

  for (const text of rejected) {
    assert.equal(OrigamiColor.parse(text), null, JSON.stringify(text));
  }
}

// CP1: RGB percentages scale exactly, so equivalent spellings share one 8-bit value.
{
  const half = OrigamiColor.parse("rgb(50% 50% 50%)");

  assert.equal(half.get("red"), 127.5);
  assert.equal(half.toString("hex"), "#808080");
  assert.ok(half.equals(OrigamiColor.rgb(127.5, 127.5, 127.5)));
  assert.ok(half.equals(OrigamiColor.parse("#808080")));
  assert.equal(OrigamiColor.parse("rgb(100% 0% 100%)").get("red"), 255);

  // Conversion noise doesn't move a half to the wrong byte: hsl(210 80% 50%) is
  // rgb(25.5 127.5 229.5), whose red converts to 25.499999999999996.
  assert.equal(OrigamiColor.hsl(210, 80, 50).toString("hex"), "#1a80e6");
  assert.ok(OrigamiColor.hsl(210, 80, 50).equals(OrigamiColor.parse("#1a80e6")));
  assert.equal(OrigamiColor.parse("rgb(100%, 0%, 100%)").get("blue"), 255);
  assert.equal(OrigamiColor.parse("rgb(20% 40% 100%)").get("green"), 102);
}

// CP2: factories and `with()` clamp, wrap hue and keep 360, reject non-finite channels, and
// `get()`/`with()` reject a channel outside the colour's space.
{
  assert.deepEqual(shape(OrigamiColor.rgb(-1, 256, 12.5, 2)), ["rgb", 0, 255, 12.5, 1]);
  assert.deepEqual(shape(OrigamiColor.hsl(720, -1, 101, -0.5)), ["hsl", 0, 0, 100, 0]);
  assert.deepEqual(shape(OrigamiColor.hsb(-30, 50, 50)), ["hsb", 330, 50, 50, 1]);
  assert.deepEqual(shape(OrigamiColor.hsb(360, 50, 50)), ["hsb", 360, 50, 50, 1]);
  assert.equal(OrigamiColor.hsb(210.4, 33.3, 0).get("hue"), 210.4, "Stored values aren't rounded");

  for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.throws(() => OrigamiColor.rgb(value, 0, 0), RangeError);
    assert.throws(() => OrigamiColor.hsl(0, 0, 0, value), RangeError);
    assert.throws(() => OrigamiColor.hsb(0, 0, 0).with("hue", value), RangeError);
  }

  const rgb = OrigamiColor.rgb(51, 102, 255);

  assert.throws(() => rgb.get("lightness"), /lightness is not an rgb channel/);
  assert.throws(() => rgb.get("hue"), RangeError);
  assert.throws(() => rgb.with("saturation", 10), RangeError);
  assert.throws(() => OrigamiColor.hsl(0, 0, 0).get("brightness"), RangeError);
  assert.throws(() => OrigamiColor.hsb(0, 0, 0).with("lightness", 1), RangeError);
  assert.equal(rgb.get("alpha"), 1, "Alpha is in every space");
  assert.deepEqual(shape(rgb.with("alpha", 0.25)), ["rgb", 51, 102, 255, 0.25]);
  assert.deepEqual(shape(rgb.with("blue", 300)), ["rgb", 51, 102, 255, 1]);
  assert.deepEqual(shape(OrigamiColor.hsb(10, 20, 30).with("hue", 370)), ["hsb", 10, 20, 30, 1]);
  assert.notEqual(rgb.with("alpha", 1), rgb, "with() always returns a new colour");
  assert.equal(Object.isFrozen(rgb), true);
  assert.equal(rgb.to("rgb"), rgb, "to() of the same space returns the colour itself");

  assert.deepEqual(OrigamiColor.channels("rgb"), ["red", "green", "blue"]);
  assert.deepEqual(OrigamiColor.channels("hsl"), ["hue", "saturation", "lightness"]);
  assert.deepEqual(OrigamiColor.channels("hsb"), ["hue", "saturation", "brightness"]);
  assert.equal(Object.isFrozen(OrigamiColor.channels("hsb")), true);
  assert.deepEqual(OrigamiColor.range("red"), { min: 0, max: 255, step: 1 });
  assert.deepEqual(OrigamiColor.range("hue"), { min: 0, max: 360, step: 1 });
  assert.deepEqual(OrigamiColor.range("brightness"), { min: 0, max: 100, step: 1 });
  assert.deepEqual(OrigamiColor.range("alpha"), { min: 0, max: 1, step: 0.01 });
  assert.equal(Object.isFrozen(OrigamiColor.range("alpha")), true);
}

/** The colour's three channels in its own space, in order. */
function channelsOf(color) {
  return OrigamiColor.channels(color.space).map((channel) => color.get(channel));
}

/** Asserts the colour is in `space` with each channel within 1e-9 of `expected`. */
function near(color, space, expected, label) {
  assert.equal(color.space, space, label);

  const actual = channelsOf(color);

  for (let index = 0; index < expected.length; index++) {
    const isNear = Math.abs(actual[index] - expected[index]) <= 1e-9;

    assert.ok(isNear, `${label}: [${actual.join(", ")}] vs [${expected.join(", ")}]`);
  }
}

// CP3: conversions against CSS Color 4's sample values, and hue and saturation kept where
// they're powerless between HSL and HSB.
{
  // Unrounded expectations from CSS Color 4's formulas: [hex, hex → hsl, hex → hsb, hsl text,
  // hsl → rgb, hsb text, hsb → rgb]. 8-bit greens and greys aren't whole percentages.
  const third = (128 / 255) * 100;
  /** @type {[string, number[], number[], string, number[], string, number[]][]} */
  const samples = [
    [
      "#3366ff",
      [225, 100, 60],
      [225, 80, 100],
      "hsl(225 100% 60%)",
      [51, 102, 255],
      "hsb(225 80% 100%)",
      [51, 102, 255],
    ],
    [
      "#ff0000",
      [0, 100, 50],
      [0, 100, 100],
      "hsl(0 100% 50%)",
      [255, 0, 0],
      "hsb(0 100% 100%)",
      [255, 0, 0],
    ],
    [
      "#008000",
      [120, 100, third / 2],
      [120, 100, third],
      "hsl(120 100% 25%)",
      [0, 127.5, 0],
      "hsb(120 100% 50%)",
      [0, 127.5, 0],
    ],
    [
      "#ffffff",
      [0, 0, 100],
      [0, 0, 100],
      "hsl(0 0% 100%)",
      [255, 255, 255],
      "hsb(0 0% 100%)",
      [255, 255, 255],
    ],
    ["#000000", [0, 0, 0], [0, 0, 0], "hsl(0 0% 0%)", [0, 0, 0], "hsb(0 0% 0%)", [0, 0, 0]],
    [
      "#808080",
      [0, 0, third],
      [0, 0, third],
      "hsl(0 0% 50%)",
      [127.5, 127.5, 127.5],
      "hsb(0 0% 50%)",
      [127.5, 127.5, 127.5],
    ],
  ];

  for (const [hex, hexHsl, hexHsb, hsl, hslRgb, hsb, hsbRgb] of samples) {
    const fromHex = OrigamiColor.parse(hex);
    const fromHsl = OrigamiColor.parse(hsl);
    const fromHsb = OrigamiColor.parse(hsb);

    near(fromHex.to("hsl"), "hsl", hexHsl, `${hex} → hsl`);
    near(fromHex.to("hsb"), "hsb", hexHsb, `${hex} → hsb`);
    near(fromHsl.to("rgb"), "rgb", hslRgb, `${hsl} → rgb`);
    near(fromHsb.to("rgb"), "rgb", hsbRgb, `${hsb} → rgb`);
    near(fromHsl.to("hsb"), "hsb", channelsOf(fromHsb), `${hsl} → hsb`);
    near(fromHsb.to("hsl"), "hsl", channelsOf(fromHsl), `${hsb} → hsl`);
    assert.equal(fromHsl.toString("hex"), hex, `${hsl} → hex`);
    assert.equal(fromHsb.toString("hex"), hex, `${hsb} → hex`);
  }

  // Without 8-bit rounding between them, HSL and HSB convert exactly.
  near(OrigamiColor.hsl(300, 50, 50).to("hsb"), "hsb", [300, 200 / 3, 75], "hsl → hsb");
  near(OrigamiColor.hsb(300, 200 / 3, 75).to("hsl"), "hsl", [300, 50, 50], "hsb → hsl");

  // `to()` of the colour's own space returns the colour.
  const own = OrigamiColor.hsb(210, 70, 40);

  assert.equal(own.to("hsb"), own);

  // HSB black keeps hue and saturation through HSL and back; HSL black through HSB.
  const black = OrigamiColor.hsb(210, 70, 0);

  assert.deepEqual(shape(black.to("hsl")), ["hsl", 210, 70, 0, 1]);
  assert.deepEqual(shape(black.to("hsl").to("hsb")), ["hsb", 210, 70, 0, 1]);
  assert.deepEqual(shape(OrigamiColor.hsl(40, 30, 0).to("hsb").to("hsl")), ["hsl", 40, 30, 0, 1]);

  // HSB grey keeps hue through HSL; RGB has no hue memory.
  assert.deepEqual(shape(OrigamiColor.hsb(210, 0, 50).to("hsl")), ["hsl", 210, 0, 50, 1]);
  assert.deepEqual(shape(OrigamiColor.hsb(210, 0, 50).to("rgb").to("hsb")), ["hsb", 0, 0, 50, 1]);

  // HSL white has no HSB saturation to keep it: the documented conversion loss.
  assert.deepEqual(shape(OrigamiColor.hsl(210, 80, 100).to("hsb")), ["hsb", 210, 0, 100, 1]);

  // The step-1 scenario: hue survives a trip through black in HSB.
  const kept = OrigamiColor.parse("#3366ff")
    .to("hsb")
    .with("brightness", 0)
    .with("hue", 210)
    .with("brightness", 80);

  assert.equal(kept.get("hue"), 210);

  // Alpha converts unchanged and channels stay in range after floating-point conversion.
  const translucent = OrigamiColor.rgb(255, 255, 254.9999, 0.37).to("hsl").to("hsb").to("rgb");

  assert.equal(translucent.get("alpha"), 0.37);
  assert.ok(translucent.get("red") <= 255 && translucent.get("red") >= 0);
}

// CP4: text formats and equality, and exact stored-state identity inside one 8-bit bucket.
{
  const color = OrigamiColor.parse("#3366ffcc");

  assert.equal(color.toString("hex"), "#3366ff");
  assert.equal(color.toString("hexa"), "#3366ffcc");
  assert.equal(color.toString(), "#3366ffcc", "hexa is the default format");
  assert.equal(String(color), "#3366ffcc");
  assert.equal(color.toString("rgb"), "rgb(51 102 255 / 0.8)");
  assert.equal(color.toString("hsl"), "hsl(225 100% 60% / 0.8)");
  assert.equal(color.toString("hsb"), "hsb(225 80% 100% / 0.8)");
  assert.equal(OrigamiColor.rgb(51, 102, 255, 0.996).toString("rgb"), "rgb(51 102 255)");
  assert.equal(OrigamiColor.rgb(51, 102, 255, 0.123).toString("rgb"), "rgb(51 102 255 / 0.12)");
  assert.equal(OrigamiColor.rgb(0.4, 0, 0).toString("hexa"), "#000000ff");
  assert.equal(OrigamiColor.hsb(359.6, 100, 100).toString("hsb"), "hsb(360 100% 100%)");

  assert.ok(color.equals(OrigamiColor.parse("rgb(51 102 255 / 80%)")));
  assert.ok(color.equals(OrigamiColor.parse("hsl(225 100% 60% / 0.8)")));
  assert.ok(!color.equals(OrigamiColor.parse("#3366ff")), "Alpha takes part");
  assert.ok(!color.equals(null));
  assert.ok(OrigamiColor.equals(null, null));
  assert.ok(!OrigamiColor.equals(color, null));
  assert.ok(!OrigamiColor.equals(null, color));
  assert.ok(OrigamiColor.hsb(0, 0, 0).equals(OrigamiColor.hsb(210, 70, 0)), "Black is black");
  assert.ok(OrigamiColor.hsb(0, 100, 100).equals(OrigamiColor.hsb(360, 100, 100)));

  // identicalColors: the same 8-bit colour, different stored state, is a real change.
  const base = OrigamiColor.hsb(0, 0, 0);

  assert.ok(identicalColors(null, null));
  assert.ok(!identicalColors(null, base));
  assert.ok(!identicalColors(base, null));
  assert.ok(identicalColors(base, OrigamiColor.hsb(0, 0, 0)));
  assert.ok(!identicalColors(base, base.with("hue", 1)), "Hue at black");
  assert.ok(!identicalColors(base, base.with("saturation", 50)), "Saturation at black");
  assert.ok(!identicalColors(OrigamiColor.hsb(0, 100, 100), OrigamiColor.hsb(360, 100, 100)));
  assert.ok(
    !identicalColors(OrigamiColor.rgb(10, 0, 0), OrigamiColor.rgb(10.2, 0, 0)),
    "One 8-bit bucket",
  );
  assert.ok(!identicalColors(base, base.to("hsl")), "Same colour, another space");
  assert.ok(!identicalColors(base, base.with("alpha", 0.5)));
}

// The channel slider's framework-free rules: default and explicit spaces, the write space, the
// gradient stops (CP13's server values) and the default value text.
const channel = await import(pathToFileURL(resolve("color/src/color-slider-channel.ts")).href);

{
  const { defaultSpace, sliderSpace } = channel;

  assert.equal(defaultSpace("red"), "rgb");
  assert.equal(defaultSpace("lightness"), "hsl");
  assert.equal(defaultSpace("hue"), "hsb");
  assert.equal(defaultSpace("saturation"), "hsb");
  assert.equal(defaultSpace("alpha"), "hsb");
  assert.equal(sliderSpace("saturation", "hsl"), "hsl");
  assert.equal(sliderSpace("alpha", "rgb"), "rgb", "Alpha is in every space");
  assert.equal(sliderSpace("hue", undefined), "hsb");
  assert.throws(() => sliderSpace("hue", "rgb"), /channel "hue" is not in space "rgb"/);
  assert.throws(() => sliderSpace("lightness", "hsb"), RangeError);
  assert.throws(() => sliderSpace("red", "hsl"), RangeError);
}

{
  const { writeSpace } = channel;
  const hsl = OrigamiColor.hsl(210, 80, 100);
  const rgb = OrigamiColor.rgb(10, 20, 30);

  assert.equal(writeSpace(hsl, "alpha", "hsb"), "hsl", "Opacity never converts");
  assert.equal(writeSpace(rgb, "alpha", "hsb"), "rgb");
  assert.equal(writeSpace(hsl, "hue", "hsb"), "hsl", "HSL and HSB share hue");
  assert.equal(writeSpace(rgb, "hue", "hsb"), "hsb", "RGB has no hue");
  assert.equal(writeSpace(hsl, "saturation", "hsb"), "hsb");
  assert.equal(writeSpace(rgb, "red", "rgb"), "rgb");
  assert.equal(writeSpace(null, "alpha", "hsb"), "hsb", "Null writes in the slider's space");

  // The cycle the write space exists for: an opacity edit on HSL white keeps its saturation, so
  // a later lightness edit shows the colour again.
  const faded = hsl.to(writeSpace(hsl, "alpha", "hsb")).with("alpha", 0.5);
  const darker = faded.to(writeSpace(faded, "lightness", "hsl")).with("lightness", 50);

  assert.deepEqual(shape(darker), ["hsl", 210, 80, 50, 0.5]);
}

{
  const { sliderStops } = channel;
  const color = OrigamiColor.hsb(210, 70, 40, 0.8);

  assert.equal(
    sliderStops(color, "hue"),
    "hsl(0 100% 50%), hsl(60 100% 50%), hsl(120 100% 50%), hsl(180 100% 50%), " +
      "hsl(240 100% 50%), hsl(300 100% 50%), hsl(360 100% 50%)",
  );
  assert.equal(sliderStops(OrigamiColor.hsb(0, 0, 0), "hue"), sliderStops(color, "hue"));
  assert.equal(
    sliderStops(color, "alpha"),
    "rgb(31 66 102 / 0), rgb(31 66 102)",
    "Transparent to opaque",
  );
  assert.equal(sliderStops(color, "brightness"), "rgb(0 0 0 / 0.8), rgb(77 166 255 / 0.8)");
  assert.equal(sliderStops(color, "saturation"), "rgb(102 102 102 / 0.8), rgb(0 51 102 / 0.8)");
  assert.equal(
    sliderStops(OrigamiColor.hsl(210, 80, 40), "lightness"),
    "rgb(0 0 0), rgb(26 128 230), rgb(255 255 255)",
    "Lightness bends at 50%",
  );
  assert.equal(sliderStops(OrigamiColor.rgb(10, 20, 30), "red"), "rgb(0 20 30), rgb(255 20 30)");
}

{
  const { channelValueText } = channel;

  assert.equal(channelValueText(210, "hue", "en-US"), "210°");
  assert.equal(channelValueText(209.6, "hue", "en-US"), "210°");
  assert.equal(channelValueText(50, "saturation", "en-US"), "50%");
  assert.equal(channelValueText(0.37, "alpha", "en-US"), "37%");
  assert.equal(channelValueText(12.4, "red", "en-US"), "12");
  assert.equal(channelValueText(50, "lightness", "de-DE"), "50\u00a0%");
}

console.log("Color model checks passed.");
