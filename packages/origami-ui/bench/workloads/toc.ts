import { Component } from "@angular/core";
import { OrigamiToc, OrigamiTocLink } from "@loozo/origami-ui/toc";

@Component({
  selector: "bench-root, bench-toc",
  imports: [OrigamiToc, OrigamiTocLink],
  template: `
    <nav ogToc aria-label="On this page">
      <ul>
        @for (section of sections; track section.id) {
          <li>
            <a [ogTocLink]="section.id" [href]="'#' + section.id">{{ section.title }}</a>
          </li>
        }
      </ul>
    </nav>
    @for (section of sections; track section.id) {
      <section>
        <h2 [id]="section.id">{{ section.title }}</h2>
        <p>{{ section.title }} text.</p>
      </section>
    }
  `,
})
export class Workload {
  readonly sections = [
    { id: "bench-toc-install", title: "Install" },
    { id: "bench-toc-usage", title: "Usage" },
    { id: "bench-toc-styling", title: "Styling" },
    { id: "bench-toc-reference", title: "Reference" },
  ];
}
