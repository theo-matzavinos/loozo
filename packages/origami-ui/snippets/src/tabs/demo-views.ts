import { Component, signal } from "@angular/core";
import {
  OrigamiTabs,
  OrigamiTabsList,
  OrigamiTabsTrigger,
  OrigamiTabsPanel,
} from "@loozo/origami-ui/tabs";

@Component({
  selector: "app-demo-views",
  imports: [OrigamiTabs, OrigamiTabsList, OrigamiTabsTrigger, OrigamiTabsPanel],
  template: `
    <section ogTabs #tabs="ogTabs" [(value)]="view">
      <div ogTabsList aria-label="Demo views">
        <button ogTabsTrigger value="output">Output</button>
        <button ogTabsTrigger value="source">Source</button>
        <button ogTabsTrigger value="playground">Playground</button>
      </div>

      <div ogTabsPanel value="output">Saved 3 of 3 files.</div>
      <div ogTabsPanel value="source">
        <pre>save(files);</pre>
      </div>
      <div ogTabsPanel value="playground" tabindex="-1">
        <!-- Render the heavy view only while its tab is selected. -->
        @if (tabs.state.value() === "playground") {
          <textarea aria-label="Playground source">save(files);</textarea>
        }
      </div>
    </section>
  `,
})
export class DemoViews {
  readonly view = signal<string | null>("output");
}
