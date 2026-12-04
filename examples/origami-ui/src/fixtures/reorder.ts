import { isPlatformBrowser } from "@angular/common";
import {
  ChangeDetectorRef,
  Component,
  Directive,
  Injector,
  PLATFORM_ID,
  Service,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import type { WritableSignal } from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import {
  FormField,
  disabled as disabledRule,
  form,
  readonly as readonlyRule,
} from "@angular/forms/signals";
import { OrigamiDialog, OrigamiDialogContent } from "@loozo/origami-ui/dialog";
import {
  OrigamiReorderGrip,
  OrigamiReorderInstructions,
  OrigamiReorderItem,
  OrigamiReorderList,
  OrigamiReorderListOptions,
  OrigamiReorderListState,
  OrigamiReorderMove,
  OrigamiReorderStatus,
} from "@loozo/origami-ui/reorder";
import type { OrigamiReorderMessages } from "@loozo/origami-ui/reorder";

// DN cases. `tickets` is a list bound `[(value)]` to five ticket types plus `archived`, which it
// never renders, and `late`, which it renders only while the `late` flag is set: the filtered view
// a consumer renders from the list's own `state.value()`. Every row has the four Move buttons, a
// plain "Edit" button and a label; `support` can be disabled, and so can the root. It sits in a 200
// px tall scroll box, so a move to an end can scroll. Every write is logged; a `reaction`, when
// set, runs in the `valueChange` handler after its write is logged. `form` is a list bound
// `[formField]` to three IDs under a flagged `readonly()` rule, with a reset. `zeros` holds `[-0,
// 7, 9]` and renders items for 0, 7 and 9: only 7 and 9 take part. `signal` is a consumer root
// whose replacement Options' value signal keeps its value while `rejecting` is set, or throws while `throwing` is; its rows have
// no `label`, so messages name them by their text. In the browser, `window.reorderFixture` is this
// fixture. Every tickets row and form row has a Grip; the tickets list has Instructions, and
// the form Grips have an authored `aria-describedby`. `long` is 20 rows in a 150 px scroll box
// inside an open `ogDialog`, with custom messages. The query `support-disabled` starts Support
// disabled and `frozen` starts the form readonly, so the server renders them; `locked` disables the form's field. `self` is 12 rows on a root that is itself a
// 150 px scroll box. `clip` is 12 rows in a 320 px scroll box that a 160 px `overflow: hidden`
// pane cuts off, through a `display: contents` wrapper whose `overflow: hidden` clips nothing.
// `tower` is a 300 px row with its Grip at the top and a 24 px row, in a 120 px scroll box.

type Flag =
  | "rootDisabled"
  | "supportDisabled"
  | "late"
  | "frozen"
  | "locked"
  | "rejecting"
  | "gripless";

const names: Record<string, string> = {
  billing: "Billing",
  support: "Support",
  sales: "Sales",
  legal: "Legal",
  late: "Late",
  archived: "Archived",
  a: "Alpha",
  b: "Bravo",
  c: "Charlie",
  x: "X-ray",
  y: "Yankee",
  z: "Zulu",
};

/** A value array as text, `-0` kept apart from `0`. */
function describe(value: readonly (string | number)[]): string {
  const parts: string[] = [];

  for (const entry of value) {
    if (Object.is(entry, -0)) {
      parts.push("-0");
    } else {
      parts.push(String(entry));
    }
  }

  return parts.join(",");
}

/** Whether two arrays hold the same entries, in order. */
function sameEntries(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }

  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) {
      return false;
    }
  }

  return true;
}

/** `<prefix>-01` to `<prefix>-<count>`. */
function numbered(prefix: string, count: number): string[] {
  const values: string[] = [];

  for (let index = 1; index <= count; index += 1) {
    values.push(`${prefix}-${String(index).padStart(2, "0")}`);
  }

  return values;
}

/** The `signal` root's value, owned by the fixture; it keeps its value while `rejecting`. */
@Service({ autoProvided: false })
export class ReorderSignalValue {
  rejecting = false;
  throwing = false;
  readonly attempts = signal<readonly string[]>([]);
  readonly touches = signal(0);
  readonly value = signal<readonly string[]>(["x", "y", "z"], {
    equal: (a, b) => {
      this.attempts.update((attempts) => [...attempts, describe(b)]);

      if (this.throwing) {
        throw new Error("The signal list rejects this write");
      }

      return this.rejecting || sameEntries(a, b);
    },
  });
}

/** A consumer root whose replacement Options read the fixture's value signal. */
@Directive({
  selector: "[signalReorder]",
  exportAs: "signalReorder",
  hostDirectives: [{ directive: OrigamiReorderList, outputs: ["touch"] }],
  host: { "(touch)": "touched()" },
  providers: [
    OrigamiReorderListOptions.provideFactory(() => {
      const list = inject<OrigamiReorderList<string>>(OrigamiReorderList);

      return {
        value: inject(ReorderSignalValue).value,
        disabled: signal(false),
        messages: list.messages,
      };
    }),
  ],
})
export class SignalReorder {
  readonly state = inject<OrigamiReorderListState<string>>(OrigamiReorderListState);
  readonly #value = inject(ReorderSignalValue);

  protected touched(): void {
    this.#value.touches.update((touches) => touches + 1);
  }
}

@Component({
  selector: "acceptance-reorder-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    FormField,
    OrigamiDialog,
    OrigamiDialogContent,
    OrigamiReorderGrip,
    OrigamiReorderInstructions,
    OrigamiReorderItem,
    OrigamiReorderList,
    OrigamiReorderMove,
    OrigamiReorderStatus,
    SignalReorder,
  ],
  providers: [ReorderSignalValue],
  styles: `
    :host {
      display: block;
      color-scheme: dark;
      background: #151820;
      color: #eef0f6;
      font:
        1rem/1.45 system-ui,
        sans-serif;
      padding: 1rem;
    }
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
    li span {
      inline-size: 8rem;
    }
    li[data-disabled] {
      opacity: 0.55;
    }
    [ogReorderGrip] {
      touch-action: none;
    }
    [ogReorderItem][data-dragging] {
      position: relative;
      z-index: 1;
      translate: 0 var(--og-reorder-offset);
      background: #26304a;
    }
    [ogReorderItem][data-drop="before"] {
      box-shadow: inset 0 2px #50ff9b;
    }
    [ogReorderItem][data-drop="after"] {
      box-shadow: inset 0 -2px #50ff9b;
    }
    .gaps li {
      block-size: auto;
      margin-block: 10px;
    }
    table {
      border-collapse: separate;
      border-spacing: 0 4px;
    }
    td {
      padding: 6px 10px;
      background: #1c2232;
    }
    .scroller {
      block-size: 200px;
      overflow-y: auto;
      border: 1px solid #9ba7be;
    }
    output {
      display: block;
    }
    .sr-only {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .long-scroller,
    .self-scroller {
      block-size: 150px;
      overflow-y: auto;
    }
    .clip-pane {
      block-size: 160px;
      overflow: hidden;
    }
    .clip-contents {
      display: contents;
      overflow: hidden;
    }
    .clip-scroller {
      block-size: 320px;
      overflow-y: auto;
    }
    .tower-scroller {
      block-size: 120px;
      overflow-y: auto;
    }
    .tower-scroller li {
      align-items: flex-start;
      block-size: auto;
    }
  `,
  template: `
    <h1>Reorder list</h1>
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach reorder behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section>
      <h2>Tickets</h2>
      <button type="button" data-testid="tickets-before">Before the tickets</button>
      <div class="scroller" data-testid="tickets-scroller">
        <div
          ogReorderList
          #tickets="ogReorderList"
          [(value)]="values.tickets"
          [disabled]="flags.rootDisabled()"
          data-testid="tickets"
          (valueChange)="record('tickets', $event)"
          (touch)="ticketsTouches.set(ticketsTouches() + 1)"
        >
          <ul>
            @for (id of visible(tickets.state.value()); track id) {
              <li
                ogReorderItem
                [value]="id"
                [label]="names[id]"
                [disabled]="id === 'support' && flags.supportDisabled()"
                [attr.data-testid]="'row-' + id"
              >
                @if (id !== "billing" || !flags.gripless()) {
                  <button
                    ogReorderGrip
                    [attr.aria-label]="'Reorder ' + names[id]"
                    [attr.data-testid]="id + '-grip'"
                    (focus)="gripFocused(id)"
                    (click)="gripClicks.set(gripClicks() + 1)"
                  >
                    ⠿
                  </button>
                }
                <span>{{ names[id] }}</span>
                <button
                  ogReorderMove="up"
                  [attr.aria-label]="'Move ' + names[id] + ' up'"
                  [attr.data-testid]="id + '-up'"
                >
                  ↑
                </button>
                <button
                  ogReorderMove="down"
                  [attr.aria-label]="'Move ' + names[id] + ' down'"
                  [attr.data-testid]="id + '-down'"
                >
                  ↓
                </button>
                <button
                  ogReorderMove="first"
                  [attr.aria-label]="'Move ' + names[id] + ' to the top'"
                  [attr.data-testid]="id + '-first'"
                >
                  ⤒
                </button>
                <button
                  ogReorderMove="last"
                  [attr.aria-label]="'Move ' + names[id] + ' to the bottom'"
                  [attr.data-testid]="id + '-last'"
                >
                  ⤓
                </button>
                <button type="button" [attr.data-testid]="id + '-edit'">Edit</button>
              </li>
            }
          </ul>
          <p ogReorderInstructions class="sr-only" data-testid="tickets-instructions"></p>
          <div ogReorderStatus data-testid="tickets-status"></div>
        </div>
      </div>
      <button type="button" data-testid="tickets-after">After the tickets</button>
      <output data-testid="tickets-value">{{ describe(values.tickets()) }}</output>
      <output data-testid="tickets-touches">{{ ticketsTouches() }}</output>
      <output data-testid="grip-clicks">{{ gripClicks() }}</output>
      <output data-testid="tickets-history">{{ history.tickets().join("|") }}</output>
      <output data-testid="tickets-state"
        >{{ describe(tickets.state.value()) }}|{{ tickets.state.disabled() }}|{{
          tickets.state.active()
        }}|{{ tickets.state.status() }}</output
      >
    </section>

    <section>
      <h2>Form</h2>
      <div ogReorderList [formField]="form.ids" data-testid="form" (valueChange)="formChanged()">
        <ul>
          @for (id of model().ids; track id) {
            <li
              ogReorderItem
              [value]="id"
              [label]="names[id]"
              [attr.data-testid]="'form-row-' + id"
            >
              <button
                ogReorderGrip
                [attr.aria-label]="'Reorder ' + names[id]"
                aria-describedby="form-help"
                [attr.data-testid]="'form-' + id + '-grip'"
              >
                ⠿
              </button>
              <span>{{ names[id] }}</span>
              <button
                ogReorderMove="up"
                [attr.aria-label]="'Move ' + names[id] + ' up'"
                [attr.data-testid]="'form-' + id + '-up'"
              >
                ↑
              </button>
              <button
                ogReorderMove="down"
                [attr.aria-label]="'Move ' + names[id] + ' down'"
                [attr.data-testid]="'form-' + id + '-down'"
              >
                ↓
              </button>
            </li>
          }
        </ul>
        <div ogReorderStatus data-testid="form-status"></div>
      </div>
      <p id="form-help">Authored help.</p>
      <button type="button" data-testid="form-after">After the form</button>
      <output data-testid="form-value">{{ model().ids.join(",") }}</output>
      <output data-testid="form-touched">{{ form.ids().touched() }}</output>
      <output data-testid="form-writes">{{ formWrites() }}</output>
    </section>

    <section>
      <h2>Signed zeros</h2>
      <div ogReorderList [(value)]="values.zeros" data-testid="zeros">
        <ul>
          @for (n of zeroRows; track n) {
            <li ogReorderItem [value]="n" [attr.data-testid]="'zero-row-' + n">
              <span>{{ n }}</span>
              <button
                ogReorderMove="up"
                [attr.aria-label]="'Move ' + n + ' up'"
                [attr.data-testid]="'zero-' + n + '-up'"
              >
                ↑
              </button>
            </li>
          }
        </ul>
      </div>
      <output data-testid="zeros-value">{{ describe(values.zeros()) }}</output>
    </section>

    <section>
      <h2>Replacement Options</h2>
      <div signalReorder #signalRoot="signalReorder" data-testid="signal">
        <ul>
          @for (id of signalRoot.state.value(); track id) {
            <li ogReorderItem [value]="id" [attr.data-testid]="'signal-row-' + id">
              <span>{{ names[id] }}</span>
              <button
                ogReorderMove="down"
                [attr.aria-label]="'Move ' + names[id] + ' down'"
                [attr.data-testid]="'signal-' + id + '-down'"
              >
                ↓
              </button>
            </li>
          }
        </ul>
        <div ogReorderStatus data-testid="signal-status"></div>
      </div>
      <output data-testid="signal-value">{{ describe(signalValue.value()) }}</output>
      <output data-testid="signal-attempts">{{ signalValue.attempts().join("|") }}</output>
      <output data-testid="signal-touches">{{ signalValue.touches() }}</output>
    </section>

    <section>
      <h2>Variable heights</h2>
      <div ogReorderList #gaps="ogReorderList" [(value)]="values.gaps" data-testid="gaps">
        <ul class="gaps">
          @for (id of gaps.state.value(); track id) {
            <li ogReorderItem [value]="id" [label]="id" [attr.data-testid]="'row-' + id">
              <button
                ogReorderGrip
                [attr.aria-label]="'Reorder ' + id"
                [attr.data-testid]="id + '-grip'"
              >
                ⠿
              </button>
              <span [style.block-size.px]="heights[id]" [style.display]="'block'">{{ id }}</span>
            </li>
          }
        </ul>
        <div ogReorderStatus data-testid="gaps-status"></div>
      </div>
      <output data-testid="gaps-value">{{ values.gaps().join(",") }}</output>
    </section>

    <section>
      <h2>Table rows</h2>
      <div ogReorderList #rowsList="ogReorderList" [(value)]="values.rows" data-testid="rows">
        <table>
          <tbody>
            @for (id of rowsList.state.value(); track id) {
              <tr ogReorderItem [value]="id" [label]="id" [attr.data-testid]="'row-' + id">
                <td>
                  <button
                    ogReorderGrip
                    [attr.aria-label]="'Reorder ' + id"
                    [attr.data-testid]="id + '-grip'"
                  >
                    ⠿
                  </button>
                </td>
                <td>{{ id }}</td>
              </tr>
            }
          </tbody>
        </table>
        <p ogReorderInstructions class="sr-only" data-testid="rows-instructions"></p>
        <div ogReorderStatus data-testid="rows-status"></div>
      </div>
      <output data-testid="rows-value">{{ values.rows().join(",") }}</output>
    </section>

    <section>
      <h2>Tall row</h2>
      <div class="tower-scroller" data-testid="tower-scroller">
        <div ogReorderList #towerList="ogReorderList" [(value)]="values.tower" data-testid="tower">
          <ul>
            @for (id of towerList.state.value(); track id) {
              <li ogReorderItem [value]="id" [label]="id" [attr.data-testid]="'row-' + id">
                <button
                  ogReorderGrip
                  [attr.aria-label]="'Reorder ' + id"
                  [attr.data-testid]="id + '-grip'"
                >
                  ⠿
                </button>
                <span [style.block-size.px]="id === 'tower' ? 300 : 24" [style.display]="'block'">
                  {{ id }}
                </span>
              </li>
            }
          </ul>
          <div ogReorderStatus data-testid="tower-status"></div>
        </div>
      </div>
      <output data-testid="tower-value">{{ values.tower().join(",") }}</output>
    </section>

    <section>
      <h2>Self-scrolling list</h2>
      <div
        ogReorderList
        #selfList="ogReorderList"
        [(value)]="values.self"
        class="self-scroller"
        data-testid="self"
      >
        <ul>
          @for (id of selfList.state.value(); track id) {
            <li ogReorderItem [value]="id" [label]="id" [attr.data-testid]="'row-' + id">
              <button
                ogReorderGrip
                [attr.aria-label]="'Reorder ' + id"
                [attr.data-testid]="id + '-grip'"
              >
                ⠿
              </button>
              <span>{{ id }}</span>
            </li>
          }
        </ul>
        <div ogReorderStatus data-testid="self-status"></div>
      </div>
      <output data-testid="self-value">{{ values.self().join(",") }}</output>
    </section>

    <section>
      <h2>Clipped scroller</h2>
      <div class="clip-pane" data-testid="clip-pane">
        <div class="clip-contents">
          <div class="clip-scroller" data-testid="clip-scroller">
            <div ogReorderList #clipList="ogReorderList" [(value)]="values.clip" data-testid="clip">
              <ul>
                @for (id of clipList.state.value(); track id) {
                  <li ogReorderItem [value]="id" [label]="id" [attr.data-testid]="'row-' + id">
                    <button
                      ogReorderGrip
                      [attr.aria-label]="'Reorder ' + id"
                      [attr.data-testid]="id + '-grip'"
                    >
                      ⠿
                    </button>
                    <span>{{ id }}</span>
                  </li>
                }
              </ul>
              <div ogReorderStatus data-testid="clip-status"></div>
            </div>
          </div>
        </div>
      </div>
      <output data-testid="clip-value">{{ values.clip().join(",") }}</output>
    </section>

    <section>
      <h2>Long list in a Dialog</h2>
      <button type="button" data-testid="long-open" (click)="longOpen.set(true)">
        Open the long list
      </button>
      <output data-testid="long-open-state">{{ longOpen() }}</output>
      <div ogDialog [(open)]="longOpen">
        <dialog ogDialogContent aria-label="Long list" data-testid="long-dialog">
          <div class="long-scroller" data-testid="long-scroller">
            <div
              ogReorderList
              #long="ogReorderList"
              [(value)]="values.long"
              [messages]="longMessages"
              data-testid="long"
              (valueChange)="record('long', $event)"
            >
              <ul>
                @for (id of long.state.value(); track id) {
                  <li ogReorderItem [value]="id" [label]="id" [attr.data-testid]="'row-' + id">
                    <button
                      ogReorderGrip
                      [attr.aria-label]="'Reorder ' + id"
                      [attr.data-testid]="id + '-grip'"
                    >
                      ⠿
                    </button>
                    <span>{{ id }}</span>
                  </li>
                }
              </ul>
              <p ogReorderInstructions class="sr-only" data-testid="long-instructions"></p>
              <div ogReorderStatus data-testid="long-status"></div>
            </div>
          </div>
        </dialog>
      </div>
      <output data-testid="long-value">{{ values.long().join(",") }}</output>
      <output data-testid="long-history">{{ history.long().join("|") }}</output>
    </section>
  `,
})
export class ReorderFixture {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  protected readonly names = names;
  protected readonly describe = describe;
  readonly signalValue = inject(ReorderSignalValue);
  readonly flags: Record<Flag, WritableSignal<boolean>> = {
    rootDisabled: signal(false),
    supportDisabled: signal(false),
    late: signal(false),
    frozen: signal(false),
    locked: signal(false),
    rejecting: signal(false),
    gripless: signal(false),
  };
  readonly values = {
    tickets: signal<readonly string[]>([
      "billing",
      "archived",
      "support",
      "sales",
      "legal",
      "late",
    ]),
    zeros: signal<readonly number[]>([-0, 7, 9]),
    long: signal<readonly string[]>(numbered("long", 20)),
    self: signal<readonly string[]>(numbered("self", 12)),
    clip: signal<readonly string[]>(numbered("clip", 12)),
    gaps: signal<readonly string[]>(["tall", "short", "mid", "tiny"]),
    rows: signal<readonly string[]>(["row-a", "row-b", "row-c", "row-d"]),
    tower: signal<readonly string[]>(["tower", "brick"]),
  };
  protected readonly heights: Record<string, number> = { tall: 90, short: 24, mid: 50, tiny: 16 };
  /** How many clicks reached a tickets Grip's own `(click)` listener. */
  readonly gripClicks = signal(0);
  readonly history = {
    tickets: signal<readonly string[]>([]),
    long: signal<readonly string[]>([]),
  };
  readonly longOpen = signal(false);
  /** Runs inside the `long` list's `moved` formatter. */
  onMoved: (() => void) | null = null;
  /** Runs inside the `long` list's `dropped` formatter. */
  onDropped: (() => void) | null = null;
  /** While set, a tickets Grip's focus handler sends focus to its row's Edit button. */
  redirectGripFocus = false;
  /** The `long` list's messages: custom text, so a test tells them from the defaults. */
  protected readonly longMessages: OrigamiReorderMessages = {
    instructions: "Custom instructions.",
    grabbed: ({ label, position, total }) => `Grabbed ${label} at ${position}/${total}.`,
    moved: ({ label, position, total }) => {
      this.onMoved?.();

      return `${label} over ${position}/${total}.`;
    },
    dropped: ({ label, position, total }) => {
      this.onDropped?.();

      return `Dropped ${label} at ${position}/${total}.`;
    },
    canceled: ({ label, from, reason }) => `Canceled ${label} at ${from} (${reason}).`,
  };
  private readonly longList = viewChild.required<OrigamiReorderList<string>>("long");
  private readonly ticketsList = viewChild.required<OrigamiReorderList<string>>("tickets");
  protected readonly zeroRows = [0, 7, 9];
  readonly model = signal<{ ids: string[] }>({ ids: ["a", "b", "c"] });
  readonly form = form(this.model, (path) => {
    readonlyRule(path.ids, () => this.flags.frozen());
    disabledRule(path.ids, () => this.flags.locked());
  });
  /** Runs in the tickets' `valueChange` handler, after the write is logged. */
  reaction: ((value: readonly string[]) => void) | null = null;
  /** Runs in the form list's `valueChange` handler. */
  formReaction: (() => void) | null = null;

  constructor() {
    const query = inject(ActivatedRoute).snapshot.queryParamMap;

    // Seeds for the server render: a disabled Support row and a readonly form.
    if (query.has("support-disabled")) {
      this.flags.supportDisabled.set(true);
    }

    if (query.has("frozen")) {
      this.flags.frozen.set(true);
    }

    if (!this.clientRendered) {
      return;
    }

    (window as unknown as { reorderFixture: ReorderFixture }).reorderFixture = this;
  }

  /** The rows a consumer renders: the list's own order, filtered. */
  protected visible(value: readonly string[]): string[] {
    const rows: string[] = [];

    for (const id of value) {
      const isLate = id === "late";

      if (id === "archived" || (isLate && !this.flags.late())) {
        continue;
      }

      rows.push(id);
    }

    return rows;
  }

  protected record(list: "tickets" | "long", value: readonly string[]): void {
    this.history[list].update((history) => [...history, describe(value)]);
    this.reaction?.(value);
  }

  /** How many times the tickets list emitted `touch`. */
  readonly ticketsTouches = signal(0);
  /** How many writes the form list made. */
  readonly formWrites = signal(0);
  readonly #injector = inject(Injector);
  readonly #changeDetector = inject(ChangeDetectorRef);

  protected formChanged(): void {
    this.formWrites.update((writes) => writes + 1);
    this.formReaction?.();
  }

  /** Resets the form's IDs through Signal Forms. */
  resetForm(): void {
    this.form.ids().reset(["a", "b", "c"]);
  }

  /** Takes a test ID's element out of the document in the next render's `write` phase. */
  removeAfterRender(testId: string): void {
    afterNextRender(
      {
        write: () => {
          document.querySelector(`[data-testid="${testId}"]`)?.remove();
        },
      },
      { injector: this.#injector },
    );
  }

  /** Focuses a test ID's element in the next render's `write` phase, as a consumer might. */
  focusAfterRender(testId: string): void {
    afterNextRender(
      {
        write: () => {
          document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.focus();
        },
      },
      { injector: this.#injector },
    );
  }

  /**
   * In the next render's `write` phase, focuses a test ID's element inside a list, then one
   * outside it, as a consumer's own after-render code might.
   */
  focusThroughAfterRender(inside: string, outside: string): void {
    afterNextRender(
      {
        write: () => {
          document.querySelector<HTMLElement>(`[data-testid="${inside}"]`)?.focus();
          document.querySelector<HTMLElement>(`[data-testid="${outside}"]`)?.focus();
        },
      },
      { injector: this.#injector },
    );
  }

  /**
   * Puts the tickets list's value back to `value` in the next render's `write` phase and renders
   * it at once, as a parent rejecting a move inside a render callback might.
   */
  restoreAfterRender(value: readonly string[]): void {
    afterNextRender(
      {
        write: () => {
          this.setModel("tickets", value);
          this.#changeDetector.detectChanges();
        },
      },
      { injector: this.#injector },
    );
  }

  /** Renders the fixture at once, as consumer code inside a render callback or formatter might. */
  renderNow(): void {
    this.#changeDetector.detectChanges();
  }

  /** Writes a list's own `value` model, its Options value, in the caller's turn. */
  setModel(list: "tickets" | "long", value: readonly string[]): void {
    if (list === "tickets") {
      this.ticketsList().value.set(value);
    } else {
      this.longList().value.set(value);
    }
  }

  protected gripFocused(id: string): void {
    if (this.redirectGripFocus) {
      document.querySelector<HTMLElement>(`[data-testid="${id}-edit"]`)?.focus();
    }
  }

  /** The tickets list's `state.active()`, read now, in the caller's turn. */
  ticketsActive(): string | null {
    return this.ticketsList().state.active();
  }

  /** Sets the `signal` root's throwing. */
  setThrowing(value: boolean): void {
    this.signalValue.throwing = value;
  }

  /** Sets the `signal` root's rejection, mirrored on its value signal. */
  setRejecting(value: boolean): void {
    this.flags.rejecting.set(value);
    this.signalValue.rejecting = value;
  }
}
