# Table of contents

A scroll spy for an on-page table of contents: you put a root on your table of contents and a link part on each of its links, and Origami marks the link of the heading the reader has scrolled to with `aria-current="location"`. You own the headings and their IDs, the links' destinations, the `<nav>` landmark, the inset that clears a sticky header and all styling.

[src/toc/guide-contents.ts](../snippets/src/toc/guide-contents.ts "playground")

| Directive      | Configuration                                                            |
| -------------- | ------------------------------------------------------------------------ |
| `ogToc`        | none; exposes `state`                                                    |
| `a[ogTocLink]` | `ogTocLink: string` (required): the ID of the heading the link points to |

## Usage

```html
<nav ogToc aria-label="On this page">
  <ul>
    @for (entry of contents(); track entry.id) {
    <li>
      <a [ogTocLink]="entry.id" [routerLink]="[]" [fragment]="entry.id">{{ entry.text }}</a>
    </li>
    }
  </ul>
</nav>
```

```css
/* Where a fragment jump puts a heading, below a 4rem sticky header; the current mark uses it too. */
html {
  scroll-padding-top: 5rem;
}

nav a[aria-current] {
  border-inline-start-color: currentColor;
}
```

Bind `ogTocLink` and the link's destination from the same value: the mark follows `ogTocLink`, navigation follows the destination. With Angular's router use `[routerLink]="[]"` and `[fragment]`: a plain `href="#…"` resolves against the document's `<base href>`, which is another page unless the app is served at that page's path. The router only scrolls to a fragment when you opt in with `provideRouter(routes, withInMemoryScrolling({ anchorScrolling: "enabled" }))`, and its anchor scroller ignores CSS `scroll-padding-top` and `scroll-margin-top`: with its default offset it puts the heading at the top of the viewport, under a sticky header (and past the line, so a later heading close below can be marked instead). Give `ViewportScroller.setOffset()` the root's `scroll-padding-top` to keep the header clearance when headings have no `scroll-margin-top`; with per-heading margins, scroll to the fragment yourself with both insets, for example with the heading's `scrollIntoView()`, as this documentation site's own handler does with the padding. Keep heading IDs unique within one table of contents; two links to one heading are both marked.

## Which heading is current

The current heading is the last one, in document order, whose top has scrolled past the root element's `scroll-padding-top`, so the heading a fragment jump lands on is current, unless a later heading passes the line at the same scroll position: one whose larger `scroll-margin-top` puts it there too, or one less than a pixel further down. A heading's own `scroll-margin-top` counts too, as it does for the jump, including under CSS `zoom` on the root or an ancestor. Above the first heading nothing is current, and in a long section with no heading on screen its heading stays current.

The last few sections of a page are often too short to scroll to that line. Over the scroll left after the last heading that can reach it, the line moves down to where the last heading ends up, so each of those sections is current in turn and the last one at the end of the page. A link to one of them scrolls to the end and marks the last heading. And when the last heading that can reach the line only reaches it within a pixel of the end, that heading stays current at the end and the ones after it are never marked, so a jump to it keeps its mark. Bottom padding on your article that lets the last section reach the line avoids both.

Only headings that exist and are rendered count. A heading is skipped while it's under `display: none` (which `hidden` gives unless your CSS overrides it) or inside `hidden="until-found"`, and while it carries `hidden` itself; it counts again once it's revealed.

Origami measures the document's own scrolling: after the root's first render, on every scroll and resize of the window, when the border box of `<html>` or `<body>` resizes, and when a link is added, removed or pointed at another heading. A layout change that moves headings without any of those (two blocks swapping heights) shows on the next scroll.

`scroll-padding-top` can be `auto`, a length, a percentage or a `calc()` of a percentage and a length; other forms count as 0.

## State

`state.current()` is the current heading's ID, or `null`. It's `null` on the server and until the first measurement in the browser. Inject `OrigamiTocState` in a descendant, or read it through a template reference (`#toc="ogToc"`).

To keep the current link visible in a table of contents that scrolls on its own, scroll that container yourself. Don't call `scrollIntoView()` on the link: it also scrolls the page when the list isn't fully on screen, which moves the reader and the current heading.

```ts
const toc = inject(OrigamiTocState);
// The element with `overflow: auto` that holds the links.
const list = inject<ElementRef<HTMLElement>>(ElementRef);

// After render, so the link already carries the new mark.
afterRenderEffect(() => {
  if (toc.current() === null) {
    return;
  }

  const scroller = list.nativeElement;
  const link = scroller.querySelector("a[aria-current]");

  if (link === null) {
    return;
  }

  const box = scroller.getBoundingClientRect();
  const linkBox = link.getBoundingClientRect();

  if (linkBox.top < box.top) {
    scroller.scrollTop -= box.top - linkBox.top;
  } else if (linkBox.bottom > box.bottom) {
    scroller.scrollTop += linkBox.bottom - box.bottom;
  }
});
```

Call it in a directive on the scrolling list inside the table of contents, when that list holds one table of contents: a nested `ogToc` inside it has its own marked link, which this lookup could find first.

## Styling the mark

Mark the current link with styles that keep its size, such as a border color, a color and an underline. When your table of contents sits above the headings in the page's flow, a heavier font weight that makes the link wrap moves every heading down, and the next measurement can unmark it again. Where it sits in its own sticky column, any style is fine.

## Composition

```ts
@Directive({
  selector: "a[appContentsLink]",
  hostDirectives: [{ directive: OrigamiTocLink, inputs: ["ogTocLink"] }],
})
export class ContentsLink {}
```

A composer exposes and binds `ogTocLink` even when it replaces the link's Options with `OrigamiTocLinkOptions.provideExisting` or `provideFactory`, because Angular rejects an unexposed required host-directive input. The replacement's `heading` drives both the mark and which heading counts.

Don't put `ogTocLink` and another part that binds `aria-current`, such as `ogPaginationLink`, on one element: one attribute can't carry both marks.

## Server rendering and hydration

Nothing is current on the server: the server can't know the scroll position, and a URL fragment never reaches it. After hydration the mark appears once the browser has scrolled, so a reload of `/guide#install` marks Install. A link in a still-dehydrated `@defer` block keeps the server's unmarked attributes until it hydrates. A plain `href="#…"` anchor at the top level of a dormant `hydrate on interaction` block carries Angular's interaction trigger, which keeps a click from navigating while it hydrates the block; a `RouterLink` click there is replayed and navigates once. What holds for every primitive is in [Server rendering and hydration](../README.md#server-rendering-and-hydration).

## Not included

No scroll-container option (it measures the document), no option to keep a clicked link marked while the page scrolls to it, no several current links, no heading directive, no output (read `state.current`), and no scrolling of the current link into view. Only horizontal writing modes are measured, and headings in shadow roots aren't found. The contract is SPEC section 42.
