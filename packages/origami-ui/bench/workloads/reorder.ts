import { Component, signal } from "@angular/core";
import {
  OrigamiReorderGrip,
  OrigamiReorderInstructions,
  OrigamiReorderItem,
  OrigamiReorderList,
  OrigamiReorderMove,
  OrigamiReorderStatus,
} from "@loozo/origami-ui/reorder";

@Component({
  selector: "bench-root, bench-reorder",
  imports: [
    OrigamiReorderList,
    OrigamiReorderItem,
    OrigamiReorderGrip,
    OrigamiReorderMove,
    OrigamiReorderInstructions,
    OrigamiReorderStatus,
  ],
  template: `
    <div ogReorderList [(value)]="order" #list="ogReorderList">
      <ol>
        @for (id of list.state.value(); track id) {
          <li ogReorderItem [value]="id">
            <button ogReorderGrip aria-label="Reorder">⠿</button>
            {{ id }}
            <button ogReorderMove="up" aria-label="Move up">↑</button>
            <button ogReorderMove="down" aria-label="Move down">↓</button>
          </li>
        }
      </ol>
      <p ogReorderInstructions></p>
      <div ogReorderStatus></div>
    </div>
  `,
})
export class Workload {
  readonly order = signal<readonly string[]>(["triage", "review", "release"]);
}
