import { NgTemplateOutlet, isPlatformBrowser } from "@angular/common";
import {
  ChangeDetectorRef,
  Component,
  PLATFORM_ID,
  afterNextRender,
  effect,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import type { WritableSignal } from "@angular/core";
import {
  FormField,
  disabled,
  form,
  minLength,
  readonly as readonlyRule,
  required,
} from "@angular/forms/signals";
import {
  OrigamiField,
  OrigamiFieldDescription,
  OrigamiFieldError,
  OrigamiFieldLabel,
} from "@loozo/origami-ui/field";
import {
  OrigamiTreeGroup,
  OrigamiTreeItem,
  OrigamiTreeItemToggle,
  OrigamiTreeMultiple,
  OrigamiTreeSingle,
} from "@loozo/origami-ui/tree";
import type { OrigamiTreeSingle as TreeSingle } from "@loozo/origami-ui/tree";
import {
  FormTree,
  ReplacedTree,
  ReplacementTree,
  EarlyToggle,
  ThrowingTree,
  TreeChildren,
  TreeRow,
  describeTree,
} from "./tree-composer.js";

// TR1–TR31. `files` is the README's recursive recipe (`#nodeTemplate`, `injector: 'outlet'`, an
// `aria-label` naming every row), Single, from Projects expanded and report.pdf selected, with a
// Toggle on every branch, a decorative `aria-hidden` icon before every name, notes.txt's label
// carrying a passive `role="group"`, a toggled `dir="rtl"` on Projects alone (a mixed-direction
// tree), and capturing listeners that can cancel every keydown, collapse every branch through the
// root's own model on a keydown, or on a focus of Notes or Drafts. `multi` is a Multiple tree in
// static markup: Fruits (expanded) holds Apple, Banana, a disabled Cherry and Date (whose value
// `dateValue` renames); Veg (collapsed) holds Kale; Grain is a leaf; with `redirect` on, Banana's
// focus listener moves focus to Grain; `vegGroup` mounts Veg's Group and `multiMounted` the whole
// tree. `locked-multi` is a Multiple tree whose only items are disabled, the first focusable.
// `siblings` holds two enabled closed branches around a disabled one and a leaf, from an unknown
// expanded value. `search` puts a Toggle's text, a decorative icon, a Group before the label and
// a `label` override where each would win a typeahead match. `fallback` has a disabled expanded
// branch whose first child is focusable while disabled, a collapsed branch whose only child is
// disabled and focusable, and a toggled root `disabled`. `reveal` nests two `until-found`
// branches around a fragment target and has a disabled `until-found` branch; with `rewrite` on,
// its `expandedChange` handler adds `extra` to the array before the next request. `lazy` loads a
// branch's children when its value enters `expanded`, until `resolveLazy()`. `animated` has a
// Group with a 400 ms exit and a selected sibling. `remount` is a whole tree in its own
// `@defer (hydrate on interaction)` block under `remountShown`, with a 400 ms Group exit and a
// Toggle with an authored focus listener; `stealFocus` moves focus outside after its child takes
// it. `order` is a deferred tree whose two rows come from separate child components. Veg has a
// Toggle, and `dropGroupOnFocus` makes its focus remove its Group and render at once.
// `nested` holds an independent tree inside an item with a toggled `disabled`. `field` binds a
// Single and a Multiple root with `[formField]` inside Fields under `required()` and
// `minLength(1)`, with flagged `readonly()` and `disabled()` rules. `replaced` and `formTree` are
// tree-composer.ts's composers, the latter under `minLength(1)` and a flagged `disabled()` rule;
// `children` declares Groups in a child component. In the browser, `window.treeFixture` is this
// fixture.

type Flag =
  | "rtl"
  | "filesDisabled"
  | "redirect"
  | "fallbackDisabled"
  | "rewrite"
  | "hostDisabled"
  | "locked"
  | "frozen"
  | "cancelKeys"
  | "vegGroup"
  | "multiMounted"
  | "collapseOnKey"
  | "collapseOnFocus"
  | "composedFrozen"
  | "remountShown"
  | "stealFocus"
  | "dropGroupOnFocus"
  | "thirdClick"
  | "earlyShown";

type Section =
  | "files"
  | "multi"
  | "fallback"
  | "reveal"
  | "lazy"
  | "animated"
  | "nested"
  | "inner"
  | "remount"
  | "order"
  | "early";

interface Node {
  readonly id: string;
  readonly name: string;
  readonly children?: readonly Node[];
}

const files: readonly Node[] = [
  {
    id: "projects",
    name: "Projects",
    children: [
      { id: "report", name: "report.pdf" },
      {
        id: "drafts",
        name: "Drafts",
        children: [
          { id: "zebra-notes", name: "Zebra notes" },
          { id: "queue", name: "Queued.txt" },
        ],
      },
      { id: "notes", name: "notes.txt" },
    ],
  },
  { id: "archive", name: "Archive", children: [{ id: "old", name: "old.txt" }] },
  { id: "zebra-desk", name: "Zebra desk" },
];

@Component({
  selector: "acceptance-tree-fixture",
  host: { "[attr.data-client-rendered]": "clientRendered" },
  imports: [
    NgTemplateOutlet,
    FormField,
    OrigamiField,
    OrigamiFieldDescription,
    OrigamiFieldError,
    OrigamiFieldLabel,
    OrigamiTreeSingle,
    OrigamiTreeMultiple,
    OrigamiTreeItem,
    OrigamiTreeGroup,
    OrigamiTreeItemToggle,
    ReplacedTree,
    FormTree,
    TreeChildren,
    TreeRow,
    EarlyToggle,
    ThrowingTree,
  ],
  providers: [{ provide: ReplacementTree, useExisting: TreeFixture }],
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
      list-style: none;
      margin: 0;
      padding-inline-start: 0;
    }
    [ogTreeGroup] {
      padding-block: 8px;
      padding-inline-start: 24px;
    }
    [ogTreeItem] {
      padding: 2px 6px;
    }
    [ogTreeItem]:focus {
      outline: 2px solid #9bb9ff;
      outline-offset: -2px;
    }
    [ogTreeItem][data-selected] > .label {
      background: #324570;
    }
    [ogTreeItem][data-disabled] {
      opacity: 0.6;
    }
    [ogTreeItemToggle] {
      inline-size: 24px;
      block-size: 24px;
      padding: 0;
      margin-inline-end: 4px;
    }
    .exiting:not([data-expanded]) {
      animation: tree-exit 400ms linear;
    }
    @keyframes tree-exit {
      from {
        opacity: 1;
      }
      to {
        opacity: 0.2;
      }
    }
    output {
      display: block;
    }
  `,
  template: `
    <h1>Tree</h1>
    <button type="button" data-testid="attach-fixture" (click)="attached.set(true)">
      Attach tree behavior
    </button>
    <output data-testid="fixture-attached">{{ attached() }}</output>

    <section>
      <h2>Files</h2>
      <button type="button" data-testid="files-before">Before the files</button>
      <ul
        ogTreeSingle
        #filesTree="ogTreeSingle"
        [(value)]="values.files"
        [(expanded)]="expanded.files"
        [disabled]="flags.filesDisabled()"
        aria-label="Files"
        data-testid="files"
        (valueChange)="record('files', $event)"
        (expandedChange)="recordExpanded('files', $event)"
        (touch)="touches.files.update(increment)"
      >
        <ng-template #nodeTemplate let-node>
          <li
            ogTreeItem
            [value]="node.id"
            #item="ogTreeItem"
            [attr.aria-label]="node.name"
            [attr.dir]="directionOf(node.id)"
            [attr.data-testid]="node.id"
          >
            @if (node.children) {
              <button
                ogTreeItemToggle
                [attr.aria-label]="'Toggle ' + node.name"
                [attr.data-testid]="node.id + '-toggle'"
              >
                {{ item.state.expanded() ? "▾" : "▸" }}
              </button>
            }
            <span aria-hidden="true" class="icon">◆</span>
            <span
              class="label"
              [attr.role]="passiveRole(node.id)"
              [attr.data-testid]="node.id + '-label'"
              >{{ node.name }}</span
            >
            @if (node.children) {
              <ul ogTreeGroup [attr.data-testid]="node.id + '-group'">
                @for (child of node.children; track child.id) {
                  <ng-container
                    *ngTemplateOutlet="
                      nodeTemplate;
                      context: { $implicit: child };
                      injector: 'outlet'
                    "
                  />
                }
              </ul>
            }
          </li>
        </ng-template>
        @for (root of files; track root.id) {
          <ng-container *ngTemplateOutlet="nodeTemplate; context: { $implicit: root }" />
        }
      </ul>
      <button type="button" data-testid="files-after">After the files</button>
      <button type="button" data-testid="files-focus" (click)="filesTree.focus()">
        Focus the files
      </button>
      <output data-testid="files-value">{{ describe(values.files()) }}</output>
      <output data-testid="files-expanded">{{ describe(expanded.files()) }}</output>
      <output data-testid="files-writes">{{ writes.files() }}</output>
      <output data-testid="files-expansions">{{ expansions.files() }}</output>
      <output data-testid="files-touches">{{ touches.files() }}</output>
      <output data-testid="files-state"
        >{{ describe(filesTree.state.expanded()) }}|{{ filesTree.state.disabled() }}</output
      >
    </section>

    <section>
      <h2>Produce</h2>
      @if (flags.multiMounted()) {
        <ul
          ogTreeMultiple
          [(value)]="multiValue"
          [(expanded)]="expanded.multi"
          aria-label="Produce"
          data-testid="multi"
          (valueChange)="record('multi', $event)"
        >
          <li ogTreeItem value="fruits" data-testid="fruits">
            <button ogTreeItemToggle aria-label="Toggle fruits" data-testid="fruits-toggle">
              ▾
            </button>
            Fruits
            <ul ogTreeGroup data-testid="fruits-group">
              <li ogTreeItem value="apple" data-testid="apple">Apple</li>
              <li ogTreeItem value="banana" data-testid="banana" (focus)="redirect()">Banana</li>
              <li ogTreeItem value="cherry" disabled data-testid="cherry">Cherry</li>
              <li ogTreeItem [value]="dateValue()" data-testid="date">Date</li>
            </ul>
          </li>
          <li ogTreeItem value="veg" data-testid="veg" (focus)="dropVegGroup()">
            <button ogTreeItemToggle aria-label="Toggle veg" data-testid="veg-toggle">▸</button>
            Veg
            @if (flags.vegGroup()) {
              <ul ogTreeGroup data-testid="veg-group">
                <li ogTreeItem value="kale" data-testid="kale">Kale</li>
              </ul>
            }
          </li>
          <li ogTreeItem value="grain" data-testid="grain">Grain</li>
        </ul>
      }
      <output data-testid="multi-value">{{ describe(multiValue()) }}</output>
      <output data-testid="multi-expanded">{{ describe(expanded.multi()) }}</output>
      <output data-testid="multi-writes">{{ writes.multi() }}</output>
      <output data-testid="multi-history">{{ history.multi().join(" | ") }}</output>
      <ul
        ogTreeMultiple
        [(value)]="lockedMultiValue"
        aria-label="Locked produce"
        data-testid="locked-multi"
        (valueChange)="lockedMultiWrites.update(increment)"
      >
        <li ogTreeItem value="lm-a" disabled focusableWhenDisabled data-testid="lm-a">Locked A</li>
        <li ogTreeItem value="lm-b" disabled data-testid="lm-b">Locked B</li>
      </ul>
      <output data-testid="locked-multi-writes">{{ lockedMultiWrites() }}</output>
    </section>

    <section>
      <h2>Siblings</h2>
      <ul
        ogTreeSingle
        [(expanded)]="expanded.siblings"
        aria-label="Siblings"
        data-testid="siblings"
        (expandedChange)="siblingWrites.update(increment)"
      >
        <li ogTreeItem value="s-a" data-testid="s-a">
          Sibling A
          <ul ogTreeGroup>
            <li ogTreeItem value="s-a1">A one</li>
          </ul>
        </li>
        <li ogTreeItem value="s-b" disabled data-testid="s-b">
          Sibling B
          <ul ogTreeGroup>
            <li ogTreeItem value="s-b1">B one</li>
          </ul>
        </li>
        <li ogTreeItem value="s-c" data-testid="s-c">
          Sibling C
          <ul ogTreeGroup>
            <li ogTreeItem value="s-c1">C one</li>
          </ul>
        </li>
        <li ogTreeItem value="s-d" data-testid="s-d">Sibling D</li>
      </ul>
      <output data-testid="siblings-expanded">{{ describe(expanded.siblings()) }}</output>
      <output data-testid="siblings-writes">{{ siblingWrites() }}</output>
    </section>

    <section>
      <h2>Search</h2>
      <ul ogTreeSingle aria-label="Search" data-testid="search">
        <li ogTreeItem value="t-toggle" data-testid="t-toggle">
          <button ogTreeItemToggle aria-label="Toggle beta">kappa</button>
          Beta
          <ul ogTreeGroup>
            <li ogTreeItem value="t-toggle-child">Child one</li>
          </ul>
        </li>
        <li ogTreeItem value="t-icon" data-testid="t-icon">
          <span aria-hidden="true">kappa</span>
          Gamma
        </li>
        <li ogTreeItem value="t-group" data-testid="t-group">
          <ul ogTreeGroup>
            <li ogTreeItem value="t-group-child">kappa inner</li>
          </ul>
          Delta
        </li>
        <li ogTreeItem value="t-label" label="kappa label" data-testid="t-label">Epsilon</li>
        <li ogTreeItem value="t-plain" data-testid="t-plain">Kite</li>
      </ul>
    </section>

    <section>
      <h2>Remount</h2>
      @if (flags.remountShown()) {
        @defer (hydrate on interaction) {
          <ul
            ogTreeSingle
            [(value)]="values.remount"
            [(expanded)]="expanded.remount"
            aria-label="Remount"
            data-testid="remount"
            (valueChange)="record('remount', $event)"
            (expandedChange)="remountExpansions.update(increment)"
          >
            <li ogTreeItem value="rm-branch" aria-label="Remount branch" data-testid="rm-branch">
              <button
                ogTreeItemToggle
                aria-label="Toggle remount branch"
                data-testid="rm-toggle"
                (focus)="toggleFocuses.update(increment)"
              >
                ▾
              </button>
              Remount branch
              <ul ogTreeGroup class="exiting" data-testid="rm-group">
                <li ogTreeItem value="rm-child" data-testid="rm-child">Remount child</li>
              </ul>
            </li>
            <li ogTreeItem value="rm-leaf" data-testid="rm-leaf">Remount leaf</li>
          </ul>
        } @placeholder {
          <p>Remount placeholder</p>
        }
      }
      <button type="button" data-testid="rm-outside">Outside the remount tree</button>
      <output data-testid="remount-value">{{ describe(values.remount()) }}</output>
      <output data-testid="remount-writes">{{ writes.remount() }}</output>
      <output data-testid="remount-expansions">{{ remountExpansions() }}</output>
      <output data-testid="remount-expanded">{{ describe(expanded.remount()) }}</output>
    </section>

    <section>
      <h2>Order</h2>
      @defer (hydrate on interaction) {
        <ul
          ogTreeSingle
          [(value)]="values.order"
          aria-label="Order"
          data-testid="order"
          (valueChange)="record('order', $event); clickThird($event)"
        >
          <acceptance-tree-row value="o-a" />
          <acceptance-tree-row value="o-b" />
          <acceptance-tree-row value="o-c" />
        </ul>
      } @placeholder {
        <p>Order placeholder</p>
      }
      <output data-testid="order-value">{{ describe(values.order()) }}</output>
      <output data-testid="order-history">{{ history.order().join(",") }}</output>
    </section>

    <section>
      <h2>Early Toggle</h2>
      @if (flags.earlyShown()) {
        <ul
          ogTreeSingle
          [(value)]="values.early"
          [(expanded)]="expanded.early"
          aria-label="Early"
          data-testid="early"
          (valueChange)="record('early', $event)"
        >
          <li ogTreeItem value="e-branch" aria-label="Early branch" data-testid="e-branch">
            <acceptance-early-toggle />
          </li>
        </ul>
      }
      <output data-testid="early-value">{{ describe(values.early()) }}</output>
      <output data-testid="early-expanded">{{ describe(expanded.early()) }}</output>
    </section>

    <section>
      <h2>Throwing</h2>
      @defer (hydrate on interaction) {
        <ul acceptanceThrowingTree #throwingTree aria-label="Throwing" data-testid="throwing"></ul>
        <output data-testid="throwing-value">{{ describe(throwingTree.chosen()) }}</output>
      } @placeholder {
        <p>Throwing placeholder</p>
      }
    </section>

    <section>
      <h2>Fallback</h2>
      <ul
        ogTreeSingle
        [(value)]="values.fallback"
        [(expanded)]="expanded.fallback"
        [disabled]="flags.fallbackDisabled()"
        aria-label="Fallback"
        data-testid="fallback"
        (valueChange)="record('fallback', $event)"
      >
        <li ogTreeItem value="locked" disabled data-testid="locked">
          <button ogTreeItemToggle aria-label="Toggle locked" data-testid="locked-toggle">▾</button>
          Locked
          <ul ogTreeGroup data-testid="locked-group">
            <li ogTreeItem value="locked-a" focusableWhenDisabled data-testid="locked-a">
              Locked A
            </li>
            <li ogTreeItem value="locked-b" data-testid="locked-b">Locked B</li>
          </ul>
        </li>
        <li ogTreeItem value="closed" data-testid="closed">
          Closed
          <ul ogTreeGroup data-testid="closed-group">
            <li ogTreeItem value="closed-a" disabled focusableWhenDisabled data-testid="closed-a">
              Closed A
            </li>
          </ul>
        </li>
        <li ogTreeItem value="open-leaf" data-testid="open-leaf">
          <button ogTreeItemToggle aria-label="Toggle open leaf" data-testid="open-leaf-toggle">
            •
          </button>
          Open leaf
        </li>
      </ul>
      <output data-testid="fallback-value">{{ describe(values.fallback()) }}</output>
      <output data-testid="fallback-expanded">{{ describe(expanded.fallback()) }}</output>
      <output data-testid="fallback-writes">{{ writes.fallback() }}</output>
    </section>

    <section>
      <h2>Reveal</h2>
      <ul
        ogTreeSingle
        #revealTree="ogTreeSingle"
        [(expanded)]="expanded.reveal"
        aria-label="Reveal"
        data-testid="reveal"
        (expandedChange)="rewrite(revealTree, $event)"
      >
        <li ogTreeItem value="outer" hiding="until-found" data-testid="outer">
          Outer
          <ul ogTreeGroup data-testid="outer-group">
            <li ogTreeItem value="inner" hiding="until-found" data-testid="inner">
              Inner
              <ul ogTreeGroup data-testid="inner-group">
                <li ogTreeItem value="needle" data-testid="needle">
                  <span id="tree-needle">Needle text</span>
                </li>
              </ul>
            </li>
          </ul>
        </li>
        <li ogTreeItem value="sealed" hiding="until-found" disabled data-testid="sealed">
          Sealed
          <ul ogTreeGroup data-testid="sealed-group">
            <li ogTreeItem value="sealed-child" data-testid="sealed-child">
              <span id="tree-sealed">Sealed text</span>
            </li>
          </ul>
        </li>
      </ul>
      <output data-testid="reveal-expanded">{{ describe(expanded.reveal()) }}</output>
      <output data-testid="reveal-expansions">{{ expansions.reveal() }}</output>
    </section>

    <section>
      <h2>Lazy</h2>
      <ul
        ogTreeSingle
        [(value)]="values.lazy"
        [(expanded)]="expanded.lazy"
        aria-label="Lazy"
        data-testid="lazy"
      >
        <li ogTreeItem value="remote" data-testid="remote">
          <button ogTreeItemToggle aria-label="Toggle remote" data-testid="remote-toggle">▸</button>
          Remote
          <ul
            ogTreeGroup
            #remoteGroup="ogTreeGroup"
            data-testid="remote-group"
            [attr.aria-busy]="lazyLoading() || null"
          >
            @if (remoteGroup.state.open()) {
              @if (lazyLoading()) {
                <li role="none" data-testid="remote-loading">Loading…</li>
              }
              @for (child of lazyChildren(); track child) {
                <li ogTreeItem [value]="child" [attr.data-testid]="child">{{ child }}</li>
              }
            }
          </ul>
        </li>
        <li ogTreeItem value="lazy-after" data-testid="lazy-after">After</li>
      </ul>
      <output data-testid="lazy-value">{{ describe(values.lazy()) }}</output>
      <output data-testid="lazy-expanded">{{ describe(expanded.lazy()) }}</output>
    </section>

    <section>
      <h2>Animated</h2>
      <ul
        ogTreeSingle
        [(value)]="values.animated"
        [(expanded)]="expanded.animated"
        aria-label="Animated"
        data-testid="animated"
      >
        <li ogTreeItem value="anim-branch" data-testid="anim-branch">
          Animated branch
          <ul ogTreeGroup class="exiting" data-testid="anim-group">
            <li ogTreeItem value="anim-child" data-testid="anim-child">Animated child</li>
          </ul>
        </li>
        <li ogTreeItem value="anim-selected" data-testid="anim-selected">Selected sibling</li>
      </ul>
      <output data-testid="animated-value">{{ describe(values.animated()) }}</output>
    </section>

    <section>
      <h2>Nested</h2>
      <ul
        ogTreeSingle
        [(value)]="values.nested"
        aria-label="Outer tree"
        data-testid="nested-outer"
        (valueChange)="record('nested', $event)"
      >
        <li ogTreeItem value="host" [disabled]="flags.hostDisabled()" data-testid="nested-host">
          Host
          <ul
            ogTreeSingle
            [(value)]="values.inner"
            aria-label="Inner tree"
            data-testid="nested-inner"
            (valueChange)="record('inner', $event)"
          >
            <li ogTreeItem value="inner-a" data-testid="inner-a">Inner A</li>
            <li ogTreeItem value="inner-b" data-testid="inner-b">Inner B</li>
          </ul>
        </li>
        <li ogTreeItem value="sibling" data-testid="nested-sibling">Sibling</li>
      </ul>
      <output data-testid="nested-value">{{ describe(values.nested()) }}</output>
      <output data-testid="inner-value">{{ describe(values.inner()) }}</output>
    </section>

    <section>
      <h2>Field</h2>
      <div ogField #folderField="ogField">
        <span ogFieldLabel data-testid="field-label">Folder</span>
        <span ogFieldDescription data-testid="field-description">Pick one folder.</span>
        <ul
          ogTreeSingle
          [formField]="folderForm.folder"
          [(expanded)]="expanded.field"
          data-testid="field-single"
          (valueChange)="formWrites.update(increment)"
        >
          <li ogTreeItem value="inbox" data-testid="inbox">Inbox</li>
          <li ogTreeItem value="sent" data-testid="sent">
            Sent
            <ul ogTreeGroup data-testid="sent-group">
              <li ogTreeItem value="sent-old" data-testid="sent-old">Old</li>
            </ul>
          </li>
        </ul>
        @if (folderField.state.errorsShown()) {
          <span ogFieldError data-testid="field-error">Pick a folder.</span>
        }
      </div>
      <div ogField>
        <span ogFieldLabel data-testid="tags-label">Tags</span>
        <span ogFieldDescription data-testid="tags-description">Pick at least one tag.</span>
        <ul ogTreeMultiple [formField]="folderForm.tags" data-testid="field-multiple">
          <li ogTreeItem value="work" data-testid="work">Work</li>
          <li ogTreeItem value="home" data-testid="home">Home</li>
        </ul>
      </div>
      <button type="button" data-testid="field-outside">Outside the fields</button>
      <button
        type="button"
        data-testid="field-focus"
        (click)="folderForm.folder().focusBoundControl()"
      >
        Focus the folder
      </button>
      <button type="button" data-testid="field-reset" (click)="folderForm.folder().reset('sent')">
        Reset the folder to Sent
      </button>
      <output data-testid="field-value">{{ describe(folderModel().folder) }}</output>
      <output data-testid="field-tags">{{ describe(folderModel().tags) }}</output>
      <output data-testid="field-writes">{{ formWrites() }}</output>
      <output data-testid="field-state"
        >{{ folderForm.folder().touched() }}|{{ folderForm.folder().invalid() }}|{{
          folderForm.tags().invalid()
        }}</output
      >
      <output data-testid="field-expanded">{{ describe(expanded.field()) }}</output>
    </section>

    <section>
      <h2>Composers</h2>
      <ul
        acceptanceReplacedTree
        [value]="decoyValue()"
        [expanded]="decoyExpanded()"
        [disabled]="false"
        (valueChange)="decoyWrites.update(increment)"
        (expandedChange)="decoyWrites.update(increment)"
        aria-label="Replaced"
        data-testid="replaced"
      ></ul>
      <output data-testid="replaced-value">{{ describe(replacedValue()) }}</output>
      <output data-testid="replaced-expanded">{{ describe(replacedExpanded()) }}</output>
      <output data-testid="replaced-decoy-writes">{{ decoyWrites() }}</output>

      <ul
        acceptanceFormTree
        [formField]="composedForm.tags"
        aria-label="Composed tags"
        data-testid="form-tree"
      ></ul>
      <button type="button" data-testid="form-outside">Outside the composed tags</button>
      <button
        type="button"
        data-testid="form-focus"
        (click)="composedForm.tags().focusBoundControl()"
      >
        Focus the composed tags
      </button>
      <button type="button" data-testid="form-reset" (click)="composedForm.tags().reset(['blue'])">
        Reset the composed tags to Blue
      </button>
      <output data-testid="form-value">{{ describe(composedModel().tags) }}</output>
      <output data-testid="form-state"
        >{{ composedForm.tags().touched() }}|{{ composedForm.tags().disabled() }}</output
      >
    </section>

    <section>
      <h2>Child components</h2>
      <ul
        ogTreeSingle
        [(expanded)]="expanded.children"
        aria-label="Children"
        data-testid="children"
      >
        <li ogTreeItem value="child-open" data-testid="child-open">
          Open
          <acceptance-tree-children branch="child-open" />
        </li>
        <li ogTreeItem value="child-closed" data-testid="child-closed">
          Closed
          <acceptance-tree-children branch="child-closed" />
        </li>
        <li ogTreeItem value="child-lazy" data-testid="child-lazy">
          Lazy
          <acceptance-tree-children branch="child-lazy" [lazy]="true" />
        </li>
      </ul>
    </section>
  `,
})
export class TreeFixture implements ReplacementTree {
  readonly clientRendered = isPlatformBrowser(inject(PLATFORM_ID)) || null;
  readonly attached = signal(false);
  protected readonly describe = describeTree;
  protected readonly increment = (count: number): number => count + 1;
  protected readonly files = files;

  readonly flags: Record<Flag, WritableSignal<boolean>> = {
    rtl: signal(false),
    filesDisabled: signal(false),
    redirect: signal(false),
    fallbackDisabled: signal(false),
    rewrite: signal(false),
    hostDisabled: signal(false),
    locked: signal(false),
    frozen: signal(false),
    cancelKeys: signal(false),
    vegGroup: signal(true),
    multiMounted: signal(true),
    collapseOnKey: signal(false),
    collapseOnFocus: signal(false),
    composedFrozen: signal(false),
    remountShown: signal(true),
    stealFocus: signal(false),
    dropGroupOnFocus: signal(false),
    thirdClick: signal(false),
    earlyShown: signal(false),
  };
  readonly values: Record<
    "files" | "fallback" | "lazy" | "animated" | "nested" | "inner" | "remount" | "order" | "early",
    WritableSignal<string | null>
  > = {
    files: signal("report"),
    fallback: signal(null),
    lazy: signal(null),
    animated: signal("anim-selected"),
    nested: signal(null),
    inner: signal(null),
    remount: signal(null),
    order: signal(null),
    early: signal(null),
  };
  readonly multiValue = signal<readonly string[]>([]);
  /** Date's value, which a case renames in place. */
  readonly dateValue = signal("date");
  readonly lockedMultiValue = signal<readonly string[]>([]);
  readonly lockedMultiWrites = signal(0);
  readonly siblingWrites = signal(0);
  readonly remountExpansions = signal(0);
  readonly toggleFocuses = signal(0);
  readonly #changeDetector = inject(ChangeDetectorRef);
  /** The Files root, whose models a capturing listener writes synchronously. */
  readonly filesTree = viewChild.required<TreeSingle>("filesTree");
  readonly expanded: Record<
    | "files"
    | "multi"
    | "fallback"
    | "reveal"
    | "lazy"
    | "animated"
    | "field"
    | "children"
    | "siblings"
    | "remount"
    | "early",
    WritableSignal<readonly string[]>
  > = {
    files: signal(["projects"]),
    multi: signal(["fruits"]),
    fallback: signal(["locked"]),
    reveal: signal([]),
    lazy: signal([]),
    animated: signal(["anim-branch"]),
    field: signal([]),
    children: signal(["child-open"]),
    siblings: signal(["unknown"]),
    remount: signal(["rm-branch"]),
    early: signal([]),
  };
  readonly writes: Record<Section, WritableSignal<number>> = {
    files: signal(0),
    multi: signal(0),
    fallback: signal(0),
    reveal: signal(0),
    lazy: signal(0),
    animated: signal(0),
    nested: signal(0),
    inner: signal(0),
    remount: signal(0),
    order: signal(0),
    early: signal(0),
  };
  readonly history: Record<Section, WritableSignal<readonly string[]>> = {
    files: signal([]),
    multi: signal([]),
    fallback: signal([]),
    reveal: signal([]),
    lazy: signal([]),
    animated: signal([]),
    nested: signal([]),
    inner: signal([]),
    remount: signal([]),
    order: signal([]),
    early: signal([]),
  };
  readonly expansions = { files: signal(0), reveal: signal(0) };
  readonly touches = { files: signal(0) };

  readonly lazyLoading = signal(false);
  readonly lazyChildren = signal<readonly string[]>([]);
  #resolveLazy: (() => void) | null = null;

  readonly folderModel = signal<{ folder: string | null; tags: readonly string[] }>({
    folder: null,
    tags: [],
  });
  readonly folderForm = form(this.folderModel, (path) => {
    required(path.folder);
    minLength(path.tags, 1);
    readonlyRule(path.folder, () => this.flags.locked());
    disabled(path.folder, () => this.flags.frozen());
  });
  readonly formWrites = signal(0);

  readonly composedModel = signal<{ tags: readonly string[] }>({ tags: [] });
  readonly composedForm = form(this.composedModel, (path) => {
    minLength(path.tags, 1);
    disabled(path.tags, () => this.flags.composedFrozen());
  });

  // The replacement: the decoys are what the exposed own `value` and `expanded` say.
  readonly replacedValue = signal<string | null>("r-leaf");
  readonly replacedExpanded = signal<readonly string[]>([]);
  readonly replacedDisabled = signal(false);
  readonly decoyValue = signal<string | null>("r-child");
  readonly decoyExpanded = signal<readonly string[]>(["r-branch"]);
  readonly decoyWrites = signal(0);

  constructor() {
    if (!this.clientRendered) {
      return;
    }

    (window as unknown as { treeFixture: TreeFixture }).treeFixture = this;

    // With `cancelKeys` on, a capturing listener cancels every keydown inside Files first.
    afterNextRender(() => {
      const filesRoot = document.querySelector('[data-testid="files"]');

      filesRoot?.addEventListener(
        "keydown",
        (event) => {
          if (this.flags.cancelKeys()) {
            event.preventDefault();
          }

          // An earlier listener collapses every branch through the root's own model, at once.
          if (this.flags.collapseOnKey()) {
            this.filesTree().expanded.set([]);
          }
        },
        { capture: true },
      );
      // A focus listener on Notes or Drafts collapses every branch the same way.
      filesRoot?.addEventListener(
        "focusin",
        (event) => {
          const target = event.target;
          const collapses =
            this.flags.collapseOnFocus() &&
            target instanceof HTMLElement &&
            ["notes", "drafts"].includes(target.dataset["testid"] ?? "");

          if (collapses) {
            this.filesTree().expanded.set([]);
          }
        },
        { capture: true },
      );
      // With `stealFocus` on, a focus on the remount child moves on to the outside button in a
      // microtask, before Angular's next render.
      document.addEventListener(
        "focusin",
        (event) => {
          const target = event.target;
          const steals =
            this.flags.stealFocus() &&
            target instanceof HTMLElement &&
            target.dataset["testid"] === "rm-child";

          if (steals) {
            queueMicrotask(() => {
              document.querySelector<HTMLElement>('[data-testid="rm-outside"]')?.focus();
            });
          }
        },
        { capture: true },
      );
    });

    // The lazy recipe: the consumer reacts to its value entering `expanded` and loads.
    effect(() => {
      const wanted = this.expanded.lazy().includes("remote");

      if (!wanted || this.lazyChildren().length > 0 || this.#resolveLazy !== null) {
        return;
      }

      this.lazyLoading.set(true);
      this.#resolveLazy = () => {
        this.lazyLoading.set(false);
        this.lazyChildren.set(["remote-a", "remote-b"]);
      };
    });
  }

  /** Finishes the lazy branch's pending load. */
  resolveLazy(): void {
    this.#resolveLazy?.();
  }

  /** Notes' label carries a passive `role="group"`, which never changes row ownership. */
  protected passiveRole(id: string): string | null {
    if (id === "notes") {
      return "group";
    }

    return null;
  }

  protected directionOf(id: string): string | null {
    if (id === "projects" && this.flags.rtl()) {
      return "rtl";
    }

    return null;
  }

  protected record(section: Section, value: string | null | readonly string[]): void {
    this.writes[section].update(this.increment);
    this.history[section].update((history) => [...history, describeTree(value)]);
  }

  protected recordExpanded(section: "files", value: readonly string[]): void {
    void value;
    this.expansions[section].update(this.increment);
  }

  /** With `thirdClick` on, the first selection of row B clicks row C by script, once. */
  protected clickThird(value: string | null): void {
    if (!this.flags.thirdClick() || value !== "o-b") {
      return;
    }

    this.flags.thirdClick.set(false);
    document.querySelector<HTMLElement>('[data-testid="o-c"]')?.click();
  }

  /** With `dropGroupOnFocus` on, Veg's focus removes its Group and renders at once. */
  protected dropVegGroup(): void {
    if (!this.flags.dropGroupOnFocus()) {
      return;
    }

    this.flags.vegGroup.set(false);
    this.#changeDetector.detectChanges();
  }

  /** With `redirect` on, Banana's focus moves focus to Grain. */
  protected redirect(): void {
    if (!this.flags.redirect()) {
      return;
    }

    document.querySelector<HTMLElement>('[data-testid="grain"]')?.focus();
  }

  /** With `rewrite` on, the first expansion write gets `extra` added before the next request. */
  protected rewrite(tree: TreeSingle, value: readonly string[]): void {
    this.expansions.reveal.update(this.increment);

    if (this.flags.rewrite() && !value.includes("extra")) {
      tree.expanded.set([...value, "extra"]);
    }
  }

  /** An external write, never counted as a user write. */
  seed(section: keyof TreeFixture["values"], value: string | null): void {
    this.values[section].set(value);
  }

  /** An external expansion write. */
  seedExpanded(section: keyof TreeFixture["expanded"], value: readonly string[]): void {
    this.expanded[section].set(value);
  }
}
