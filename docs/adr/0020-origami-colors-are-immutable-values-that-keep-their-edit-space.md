# Origami colours are immutable values that keep their edit space

Every Origami colour part (`/color`) reads and writes one `OrigamiColor | null`: an immutable class holding an sRGB colour with alpha in one edit space, RGB, HSL or HSB, with its channels stored exactly as written. Parts edit a colour in their own space and convert only when they must: HSL and HSB convert directly and keep hue and saturation where they're powerless, so a picker dragged through black or grey keeps its hue. `OrigamiColor.parse()` reads hex and `rgb()`, `hsl()` and `hsb()` text, `toString()` writes five formats, `equals()` compares the 8-bit RGBA a colour renders as and `get()` or `with()` of a channel outside the colour's space throws instead of converting. A form bound to a picker holds the object; saving text is the consumer's `toString(format)`.

## Considered options

- **A CSS string as the value** (`"#3366ff"`, as native `<input type="color">`): serializes as it is, but hex has no hue at black or grey, so the hue thumb jumps to 0 whenever brightness reaches 0, and every part would parse on every read.
- **Plain readonly records with free functions** (Reka's shape): tree-shakes per function, but every consumer imports helpers for what a class offers in a template (`color.equals(other)`, `color.toString("hex")`), and the parts need the parser anyway.
- **Converting silently in `get()` and `with()`**: never throws, but "saturation" would mean HSL saturation on one colour and HSB saturation on another under one name.
- **OKLCH, Lab or HWB edit spaces**: left out by loozo for this family; sRGB RGB, HSL and HSB cover the parts' gradients exactly.

## Consequences

The value carries its edit space, so two colours that look identical can be different values: the owner's write guard compares stored state (same space, every channel `===`), and `equals()` is used only where 8-bit equality is the point, such as matching a preset. Text formats round, and hex or RGB text loses the hue memory of a grey; HSL or HSB text keeps it rounded. Every consumer of a colour part pulls the parser into its bundle, about 2–3 KB. Named colours, gamut mapping and `none` are left out.

Evidence: research-1.md (React Aria, Kobalte, Reka, Ark/Zag, ng-primitives and the APG colour pickers) and prototype-1.md and prototype-2.md (hue kept through black, exact writes at black) in the 058a097e work evidence; loozo's approval of plan-3 on 2026-12-02.
