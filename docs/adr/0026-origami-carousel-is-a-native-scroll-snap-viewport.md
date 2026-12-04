# Origami's Carousel is a native scroll-snap viewport with scroll position as truth

The Carousel's viewport is the browser's own horizontal scroller with `scroll-snap-type: x mandatory`, one slide per view, and the slide it rests on is the settled slide. Touch, trackpad and wheel swipe are the browser's, so they work before hydration and need no gesture code. Previous, Next, the slide picker and rotation call `scrollTo` without `behavior`, leaving motion to the consumer's CSS `scroll-behavior` (smooth only under `prefers-reduced-motion: no-preference`), and every `scrollend` is attributed to the one live move or to the user. Only the settled slide is interactive; the others, and every slide while a control's move scrolls, are `inert`.

## Considered options

- **Transform-driven slides (Embla, spartan Helm)**: exact control of motion and one-slide steps, but every swipe needs Origami pointer code, which this slice excludes with mouse drag, and nothing swipes before hydration.
- **Switching the displayed slide (the APG examples)**: the smallest, with no geometry, but no swipe and no scroll-snap at all, which the parked scope names.

## Consequences

Origami measures geometry from the viewport's padding edge at read time and supports one slide per view with start alignment, any gap, borders and absolute scroll padding in LTR and RTL; a slide `scroll-margin`, centered alignment and several slides per view are unsupported, and a move the browser refuses settles on the nearest slide instead of getting stuck. A fast native fling can pass several slides; only Previous and Next promise one. Firefox and WebKit can't paint a non-first initial slide before hydration (`scroll-initial-target` is Chromium-only), so they show the first slide, inert, and align once at hydration. A scroll made before hydration is adopted at the first browser render. A slide has a second `inert` writer when co-applied with a Popover-family Content or `ogNavigationMenuPanel`, which is unsupported, stated in AGENTS.md, `.macroscope/correctness/`, SPEC section 54 and the Carousel README. Mouse drag, vertical carousels and several slides per view remain possible on this engine and are designed separately.

Evidence: research-1.md (Zag, Reka, Spectrum, Embla, spartan and the APG examples), prototype-1.md (native scroll-snap in three engines), prototype-2.md (SSR and replay ordering), prototype-3.md, prototype-4.md and prototype-5.md (the move, focus and rotation rules in plain JS and Angular), check-1.md (CSS `scroll-behavior` drives `scrollTo`) and plan-4.md (decision D1) in the 3a66d4c1 work evidence; loozo's approval of plan-4 on 2026-12-03.
