import { isPlatformBrowser } from "@angular/common";
import { Component, Directive, PLATFORM_ID, inject, input, signal } from "@angular/core";
import {
  OrigamiReorderGrip,
  OrigamiReorderInstructions,
  OrigamiReorderItem,
  OrigamiReorderItemOptions,
  OrigamiReorderList,
  OrigamiReorderListState,
  OrigamiReorderMove,
  OrigamiReorderMoveOptions,
  OrigamiReorderStatus,
} from "@loozo/origami-ui/reorder";
import type { OrigamiReorderDirection } from "@loozo/origami-ui/reorder";

// DN12. Consumer parts composing the Reorder list's through `hostDirectives`:
// - `acceptanceTaskList` exposes the root's `value` model and `disabled`;
// - `acceptanceTask` exposes the item's `value` and `label`;
// - `acceptancePinnedTask` takes its whole item configuration from a factory: value `pinned`,
//   label "Pinned task"; its exposed own `value`, which Angular still requires, is a decoy;
// - `acceptanceTaskHandle` is a Grip, `acceptanceTaskHelp` Instructions and
//   `acceptanceTaskAnnouncer` Status, with nothing exposed;
// - `acceptanceTaskStep` is a Move button whose existing Options are its own record: its
//   `stepTo` input is the effective direction, and the exposed own direction a decoy.

@Directive({
  selector: "[acceptanceTaskList]",
  exportAs: "acceptanceTaskList",
  hostDirectives: [
    { directive: OrigamiReorderList, inputs: ["value", "disabled"], outputs: ["valueChange"] },
  ],
})
export class TaskList {
  readonly state = inject<OrigamiReorderListState<string>>(OrigamiReorderListState);
}

@Directive({
  selector: "[acceptanceTask]",
  hostDirectives: [{ directive: OrigamiReorderItem, inputs: ["value", "label"] }],
})
export class Task {}

@Directive({
  selector: "[acceptancePinnedTask]",
  hostDirectives: [{ directive: OrigamiReorderItem, inputs: ["value: decoyValue"] }],
  providers: [
    OrigamiReorderItemOptions.provideFactory(() => ({
      value: signal("pinned"),
      label: signal<string | null>("Pinned task"),
      disabled: signal(false),
    })),
  ],
})
export class PinnedTask {}

@Directive({ selector: "button[acceptanceTaskHandle]", hostDirectives: [OrigamiReorderGrip] })
export class TaskHandle {}

@Directive({ selector: "[acceptanceTaskHelp]", hostDirectives: [OrigamiReorderInstructions] })
export class TaskHelp {}

@Directive({ selector: "[acceptanceTaskAnnouncer]", hostDirectives: [OrigamiReorderStatus] })
export class TaskAnnouncer {}

@Directive({
  selector: "button[acceptanceTaskStep]",
  hostDirectives: [{ directive: OrigamiReorderMove, inputs: ["ogReorderMove: decoyDirection"] }],
  providers: [OrigamiReorderMoveOptions.provideExisting(() => TaskStep)],
})
export class TaskStep implements OrigamiReorderMoveOptions {
  readonly direction = input.required<OrigamiReorderDirection>({ alias: "stepTo" });
}

@Component({
  selector: "acceptance-reorder-composer-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [TaskList, Task, PinnedTask, TaskHandle, TaskHelp, TaskAnnouncer, TaskStep],
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 6px;
      block-size: 44px;
    }
    [acceptanceTaskHandle] {
      touch-action: none;
    }
    li[data-dragging] {
      position: relative;
      translate: 0 var(--og-reorder-offset);
    }
  `,
  template: `
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach composed reorder behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <div
      acceptanceTaskList
      #tasks="acceptanceTaskList"
      [(value)]="value"
      (valueChange)="history.set([...history(), $event.join(',')])"
      data-testid="tasks"
    >
      <ul>
        @for (id of tasks.state.value(); track id) {
          @if (id === "pinned") {
            <li acceptancePinnedTask decoyValue="decoy" data-testid="row-pinned">
              <button acceptanceTaskHandle aria-label="Reorder pinned" data-testid="pinned-handle">
                ⠿
              </button>
              <span>Pinned</span>
              <button
                acceptanceTaskStep
                decoyDirection="up"
                stepTo="down"
                aria-label="Pinned down"
                data-testid="pinned-down"
              >
                ↓
              </button>
            </li>
          } @else {
            <li acceptanceTask [value]="id" [label]="'Task ' + id" [attr.data-testid]="'row-' + id">
              <button
                acceptanceTaskHandle
                [attr.aria-label]="'Reorder ' + id"
                [attr.data-testid]="id + '-handle'"
              >
                ⠿
              </button>
              <span>{{ id }}</span>
              <button
                acceptanceTaskStep
                decoyDirection="up"
                stepTo="down"
                [attr.aria-label]="id + ' down'"
                [attr.data-testid]="id + '-down'"
              >
                ↓
              </button>
              <button
                acceptanceTaskStep
                decoyDirection="up"
                stepTo="first"
                [attr.aria-label]="id + ' to the top'"
                [attr.data-testid]="id + '-first'"
              >
                ⤒
              </button>
            </li>
          }
        }
      </ul>
      <p acceptanceTaskHelp hidden data-testid="tasks-help"></p>
      <div acceptanceTaskAnnouncer data-testid="tasks-status"></div>
    </div>
    <output data-testid="tasks-value">{{ value().join(",") }}</output>
    <output data-testid="tasks-history">{{ history().join("|") }}</output>
  `,
})
export class ReorderComposerFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  readonly value = signal<readonly string[]>(["one", "pinned", "two", "three"]);
  /** Every write, in order. */
  readonly history = signal<readonly string[]>([]);
}
