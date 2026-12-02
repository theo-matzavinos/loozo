# The Origami Slider's several thumbs are a separate root with an array value and `minValue`/`maxValue` bounds

Several thumbs on one range live on a new root, `ogSliderMultiple`, whose `value` is a `readonly number[]` with one entry per Thumb in DOM order, written as a fresh array with one slot changed; `ogSlider` keeps its `number` value unchanged. It's a Signal Forms value control for a `number[]` or `readonly number[]` field, so a range is one form field with one `touch` and one `valueCommit` carrying the whole array, as the Checkbox group binds one array (SPEC §45). Its bounds are `minValue` and `maxValue`, not `min` and `max`, because the Angular compiler reserves `min` and `max` on a `[formField]` host for the field's `min()` and `max()` rules, and those rules take number fields only: an array control can't receive them, and a `[min]` of its own would collide with the reserved name. Both roots share one private Context through a private model, so every gesture, write and commit rule exists once and a single value is the one-slot case; each model supplies the rules that differ (Thumb order, runs, ARIA bounds, press choice, stacked-press hand-off, focus), so `ogSlider` doesn't ship the several-thumb ones.

## Considered options

- **A number per Thumb, each Thumb its own form control:** keeps `min`/`max`, but a range becomes two fields whose order and gap no one validates together, with two touches and two commits per edit; every surveyed library (Radix, Base UI, React Aria, Zag) models a range as one array.
- **An array `value` on `ogSlider` itself:** one root, but `FormValueControl<number>` becomes a union whose `min()`/`max()` rules apply only in one shape, and every existing caller's types widen.
- **A separate Multiple Context:** duplicates about 500 lines of gesture and commit rules, so a fix lands in one copy only.

## Consequences

The names differ from `ogSlider`'s, which the README and SPEC §29 say in one line, and a form binds the bounds itself or through a custom metadata key. The root is its Field's group control, named and described on the root, with `aria-invalid` and `aria-readonly` on each Thumb. A Thumb without a value is inert, and a value without a Thumb is kept and still bounds its neighbours, so an async form value (`[]`, then data) renders without errors.

Evidence: research-3.md §1–2, decisions.md (2026-11-30, 2026-12-01) and plan-3.md/plan-5.md in the work evidence of item 24148b53 (2026-11-28T14-13-54-644Z…).
