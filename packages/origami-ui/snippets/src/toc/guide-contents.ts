import { Component } from "@angular/core";
import { RouterLink } from "@angular/router";
import { OrigamiToc, OrigamiTocLink } from "@loozo/origami-ui/toc";

// A guide's "On this page" list beside its sections. Scroll the page: the link of the section
// you're reading gets `aria-current="location"`, and a link click jumps to its heading, which is
// then current. The links are RouterLinks to a fragment of the current page: a plain `href="#…"`
// resolves against the document's `<base href>`, another page in most apps. The jump is the app's:
// enable the router's `anchorScrolling` with a `ViewportScroller` offset equal to the root's
// `scroll-padding-top` (it ignores both CSS insets), or scroll to the fragment yourself as this
// site does. The mark keeps the
// link's size (a border, full opacity and an underline), so it never moves the headings. The landmark, the
// headings and their IDs, and the styles are the consumer's.
@Component({
  selector: "app-guide-contents",
  imports: [RouterLink, OrigamiToc, OrigamiTocLink],
  template: `
    <div class="guide">
      <nav ogToc aria-label="Guide contents">
        <ul>
          @for (section of sections; track section.id) {
            <li>
              <a [ogTocLink]="section.id" [routerLink]="[]" [fragment]="section.id">{{
                section.title
              }}</a>
            </li>
          }
        </ul>
      </nav>
      <div>
        @for (section of sections; track section.id) {
          <section>
            <h3 [id]="section.id">{{ section.title }}</h3>
            <p>{{ section.text }}</p>
          </section>
        }
      </div>
    </div>
  `,
  styles: `
    .guide {
      display: flex;
      flex-wrap: wrap;
      gap: 1.5rem;
      align-items: start;
    }

    nav {
      flex: 0 0 10rem;
    }

    ul {
      margin: 0;
      padding: 0;
      border-inline-start: 1px solid color-mix(in srgb, currentColor 25%, transparent);
      list-style: none;
    }

    a {
      display: block;
      margin-inline-start: -1px;
      padding: 0.2rem 0 0.2rem 0.75rem;
      border-inline-start: 1px solid transparent;
      color: inherit;
      opacity: 0.75;
      text-decoration: none;
    }

    a[aria-current] {
      border-inline-start-color: currentColor;
      opacity: 1;
      text-decoration: underline;
    }

    section {
      min-block-size: 14rem;
    }

    .guide > div {
      flex: 1 1 16rem;
    }
  `,
})
export class GuideContents {
  readonly sections = [
    {
      id: "guide-install",
      title: "Install",
      text: "Add the package and import the directives where your table of contents lives.",
    },
    {
      id: "guide-mark",
      title: "Mark the links",
      text: "Put ogToc on the nav and ogTocLink on each link, bound from the heading's ID.",
    },
    {
      id: "guide-header",
      title: "Clear the header",
      text: "Set scroll-padding-top on the root element so a jump stops below a sticky header.",
    },
    {
      id: "guide-style",
      title: "Style the mark",
      text: "Style a[aria-current] with a border, a colour or an underline that keeps the size.",
    },
  ];
}
