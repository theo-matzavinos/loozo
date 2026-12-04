# Carousel

A carousel shows one slide at a time from a horizontal row of slides, with Previous and Next buttons, a row of buttons that each jump to a slide, and optionally automatic rotation with a Stop/Start button. It follows the [APG carousel](https://www.w3.org/WAI/ARIA/apg/patterns/carousel/) pattern with grouped slide buttons. The slides sit in a native scroll-snap scroller, so touch, trackpad and wheel swipe work before and after hydration without gesture code; the buttons scroll it. Only the slide the carousel rests on is interactive: the others are `inert`, so Tab and screen readers skip them. During a button's move every slide is inert; during a swipe the slide it started from stays interactive until the swipe settles.

[src/carousel/hero-banner.ts](../snippets/src/carousel/hero-banner.ts "playground")

| Part                   | Configuration                                                                                                                                                                                                   |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ogCarousel`           | `value` model, the requested slide's value (default `null`, the first), `loop` (default `false`), `rotationInterval` (ms, default `null`), `roleDescription` (`"carousel"`), `slideRoleDescription` (`"slide"`) |
| `ogCarouselViewport`   | `id` (default generated)                                                                                                                                                                                        |
| `ogCarouselSlide`      | `value`, required and unique                                                                                                                                                                                    |
| `ogCarouselPrevious`   | none; on a `<button>`                                                                                                                                                                                           |
| `ogCarouselNext`       | none; on a `<button>`                                                                                                                                                                                           |
| `ogCarouselPicker`     | none                                                                                                                                                                                                            |
| `ogCarouselPickerItem` | `value`, the slide it jumps to, required; on a `<button>`                                                                                                                                                       |
| `ogCarouselRotation`   | none; on a `<button>`                                                                                                                                                                                           |

```html
<section
  ogCarousel
  aria-label="Featured products"
  [(value)]="slide"
  [rotationInterval]="6000"
  #carousel="ogCarousel"
  class="hero"
>
  <button ogCarouselRotation>
    {{ carousel.state.rotating() ? "Stop" : "Start" }} automatic slide show
  </button>
  <div ogCarouselViewport class="hero-viewport">
    @for (p of products; track p.id) {
    <div ogCarouselSlide [value]="p.id" [attr.aria-labelledby]="'title-' + p.id">
      <a [href]="p.url"
        ><img [src]="p.image" alt="" /><span [id]="'title-' + p.id">{{ p.name }}</span></a
      >
    </div>
    }
  </div>
  <button ogCarouselPrevious aria-label="Previous slide">‹</button>
  <button ogCarouselNext aria-label="Next slide">›</button>
  <div ogCarouselPicker aria-label="Choose slide">
    @for (p of products; track p.id) {
    <button ogCarouselPickerItem [value]="p.id" [attr.aria-label]="p.name"></button>
    }
  </div>
</section>
```

## Layout and motion are yours

The viewport binds only `overflow-x: auto`, `overflow-y: hidden` and `scroll-snap-type: x mandatory`, and every slide `scroll-snap-align: start`. Lay the slides out one per view, and own the motion with CSS `scroll-behavior`:

```css
.hero-viewport {
  display: flex;
  gap: 12px;
  scrollbar-width: none;
}
.hero-viewport > * {
  flex: 0 0 100%;
  min-inline-size: 0;
}
.hero-viewport img {
  max-inline-size: 100%;
}
@media (prefers-reduced-motion: no-preference) {
  .hero-viewport {
    scroll-behavior: smooth;
  }
}
```

Without `scroll-behavior: smooth` every move the carousel makes (Previous, Next, the picker, rotation, an application write) is instant; a swipe or wheel still runs as long as the browser's own gesture and snap take. Supported: one slide per view in a flex or grid row, any gap, borders and padding on the viewport, an absolute `scroll-padding-inline-start`, left-to-right or right-to-left on the page or on the viewport, and an ancestor's scale or translation, such as an entrance animation (rotation and skew aren't supported). Several slides per view, centered alignment, a slide `scroll-margin` and a percentage `scroll-padding` aren't supported: the carousel measures them wrong, and a move whose destination the browser refuses (it stops short after one retry) settles on the nearest slide instead of getting stuck. A fast fling can pass several slides; only Previous and Next promise one. Revealing a hidden carousel, or resizing it, realigns it in the next animation frame, so a browser may paint the old position for one frame (seen in Firefox).

## Semantics are yours

- Name the root, with `aria-label` or `aria-labelledby`. It is a `region` landmark, so on a page with several carousels name each one.
- Name every slide: `aria-labelledby` its title, or `aria-label="2 of 5"` without one. Name each picker button like its slide with `aria-label`, such as its title's text or `aria-label="Slide 2"`: an `aria-labelledby` pointing into a slide names nothing while that slide is `inert`, which Chromium leaves out of the button's name.
- Name Previous and Next, and label the rotation control from `state.rotating()`: it has no `aria-pressed`, as APG asks.
- Place the rotation control first in the carousel, before the slides.
- Give each slide a distinct `value`. Two slides with the same value aren't supported.
- Keep the viewport for the root's lifetime: to swap it, swap the whole carousel. The slide order is read when slides are added or removed, so reordering keyed slides in place, without adding or removing one, isn't supported: give the moved slides new keys instead.

## Moving

- Previous and Next move one slide from where the carousel is heading, so two quick presses move two slides. At the ends without `loop` they are disabled but stay focusable (`aria-disabled`), so focus stays on Next when it reaches the last slide.
- A picker button jumps to its slide; the current slide's button is `aria-disabled` and keeps its Tab stop.
- `valueChange` emits only when the value changes: after a removed slide's fallback keeps the old request, picking that slide again moves without an output.
- Writing `value` yourself scrolls the carousel there without emitting `valueChange`. `null` goes to the first slide. A value that names no slide is kept, the carousel stays where it is, and it moves once a slide with that value arrives, unless a button, a swipe or rotation has written another value since.
- A swipe or wheel that settles on another slide writes `value` once. A swipe during a button's move takes it over: the slide where the browser settles wins.
- During a button's move every slide is `inert`, so Tab and clicks can't land in a slide that is still sliding in; focus inside the outgoing slide waits on the viewport and lands on the new slide when the move ends. After a swipe, focus inside the outgoing slide moves to the new slide.
- Removing the current slide moves the carousel to the slide now in its place, or the last one, without writing `value`. Removing the slide that itself holds focus leaves focus where the browser puts it, usually the page.

## Rotation

With a `rotationInterval`, at least two slides and an `ogCarouselRotation` control, the carousel rotates on load and advances one slide per interval, wrapping from the last slide to the first whatever `loop` says. It starts stopped under `prefers-reduced-motion: reduce` and when keyboard focus is already inside. While it rotates the viewport's `aria-live` is `off`; otherwise `polite`.

- Stop, Previous, Next, a picker button, a swipe or wheel on the viewport, and keyboard focus anywhere in the carousel, the rotation control included, stop it until someone presses Start. A mouse click on Stop doesn't stop it early through the click's focus.
- The pointer over the carousel and a hidden page pause it; Start while the pointer is over the carousel rotates anyway, until the pointer comes back.
- Each interval starts after a move ends, so a slide is never cut short.

## Inert slides

Text in an `inert` slide isn't found by find-in-page, and a form control in one can't take focus, including for form validation. Put form fields outside the slides, or on one slide.

## Replacing Options

`OrigamiCarouselOptions`, `OrigamiCarouselSlideOptions` and `OrigamiCarouselPickerItemOptions` can be replaced with `provideExisting` or `provideFactory`, as for every Origami primitive; a replacement supplies every field, and its `value` may be a plain writable signal. Any part can be a component's through `hostDirectives`.

## State and attributes

- `state` on the root (`#carousel="ogCarousel"`): `value()` is the slide the carousel is at or heading to, which changes at a click before the scroll ends, `null` only with no slides; `index()` and `count()`; `previous()` and `next()`, the steps' destinations; `moving()`; `rotating()`.
- The root carries `role="region"`, `aria-roledescription`, `data-moving` during a move and `data-rotating` while it rotates.
- The viewport carries its `id`, `tabindex="-1"`, `aria-live` and `aria-atomic="false"`.
- Each slide carries `role="group"`, `aria-roledescription`, `tabindex="-1"`, `inert` unless it is the settled slide (every slide while a move the carousel makes is scrolling), and `data-current` on the slide the carousel is at or heading to.
- Previous and Next carry `aria-controls` naming the viewport and the disabled attributes at an end; a picker button carries `data-current` and the disabled attributes on the current slide.

## Server rendering and hydration

The server renders the requested slide as current and interactive, with `scroll-initial-target: nearest`: Chromium shows it before hydration, while Firefox and WebKit show the first slide (inert) and jump to the requested one at hydration. A swipe before hydration is kept: the carousel adopts the slide the user scrolled to, and a Next pressed before hydration steps from it. A swipe back to the very start with a non-first requested slide is aligned to the requested slide instead, and a fling still moving at hydration may be cut short or settle later. The rotation label and the live region render as rotating when rotation is available on the server, and stopped otherwise; they change once at hydration under reduced motion, with keyboard focus already in the carousel, or when hydration adopts a swipe, which stops rotation as a swipe after hydration does. A rotation press replayed after hydration only ever stops rotation. Root, viewport and slides must hydrate in one block; a control may sit in the same block or in one nested inside it, but a control in a sibling block that hydrates first does nothing.

## Composition limits

- A slide on the same element as another part that writes `inert`, such as a Popover, Tooltip or Hover card Content or a Navigation menu Panel, isn't supported: put the slide around that part's element.
- A carousel on the element of another Origami part that takes `value` or binds `role` (its own slide or picker item, a Tabs Panel, a tree item) isn't supported, because both bind them: put the carousel inside that element.
- A viewport on the element of another Origami part that writes `id` or `tabindex`, such as a Tabs Panel, isn't supported, because each binds its own generated `id` and one `aria-controls` names no element: put the viewport inside that element.

## Not included

No tabbed slide picker, no several slides per view or per move, no centered alignment, no mouse drag or gesture code, no vertical carousel, no cloned slides for a visually continuous loop (a wrap scrolls back across the row), no arrow keys on the viewport beyond the browser's own scrolling, no imperative API, no two-way `rotating`, no Indicator and no generated slide IDs. Touch swipes are verified only with Chromium's automated touch input; physical trackpads and touchscreens have no automated run.
