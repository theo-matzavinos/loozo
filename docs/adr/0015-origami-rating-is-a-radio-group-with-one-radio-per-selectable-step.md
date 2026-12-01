# Origami Rating is a radio group with one radio per selectable step, not a slider

`ogRating` is a `role="radiogroup"` whose `ogRatingItem`s are `<button role="radio">`, one per value the user can pick: five radios for whole stars, ten for half stars, where each star is two buttons styled as its start and end halves. Each radio has its own name and `aria-checked`; the value is the checked radio's number or null. It's a new `/rating` entry point on the package-private roving focus, the single-selection write rule, Field membership and Button, the same pieces RadioGroup is built from, with a numeric value, opt-in clearing, a hover preview, a per-item `data-filled` and arrows that stop at the ends (the roving focus gained an optional `wrap`, true by default). A score the user can't change, such as an average, is a Meter styled as stars, not a Rating.

## Considered options

- **One slider with presentational stars** (Bits UI, ng-primitives, APG's ten-choice example): one tab stop and one announced value, and fractional values for free. APG warns that some touch assistive technologies don't synthesize the keys a custom slider needs, a slider can't be checked by tapping a star without pointer math, and Origami's Slider (SPEC section 29) is a value-on-a-track control with drag, thumb and Page keys a rating doesn't want.
- **One radio per star, integer only, with a half state on it** (Zag, Kobalte): five radios at most, but ARIA has no half-checked radio, so the upcoming half choices aren't exposed and the radio's name has to change with the value.
- **Compose RadioGroup's root and items**: RadioGroup's value is a string and it has no clearing, preview or fill hook; it would have to become generic over its value and gain those hooks inside a shipped primitive for one consumer. An `ogRadioGroupIndicator` can't draw a fill: it measures one checked item and can't show a preview (ADR 0013).

## Consequences

Every selectable step is its own announced choice ("2.5 stars, radio, 5 of 10"), which APG accepts below about seven choices and loozo accepted for ten half steps; keyboard users press once per step. The consumer names every step, keeps steps in ascending DOM order and supplies the glyphs; nothing is validated. A replayed click acts like a live one, as RadioGroup's does, while a replayed keydown is ignored. Number keys, Page keys, a slider mode, `allowHalf`/`step` inputs and fractional display are left out.

Evidence: research-1.md (Zag/Ark, Bits UI, Kobalte, Reka, Angular Primitives, Material UI and APG), prototype-1.md (half-star hit testing in LTR and RTL in three engines, the preview against keys and touch, what Angular 22.3 queues for replay, and the roving `wrap` option) and prototype-2.md (replayed clicks and keys with Signal Forms in three hydration setups) in the d20b9ae0 work evidence; loozo's approval of plan-4 on 2026-12-01.
