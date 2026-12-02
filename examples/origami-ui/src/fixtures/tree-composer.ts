import { isPlatformBrowser } from "@angular/common";
import {
  Component,
  DestroyRef,
  Directive,
  ElementRef,
  PLATFORM_ID,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
} from "@angular/core";
import type { WritableSignal } from "@angular/core";
import type { FormValueControl } from "@angular/forms/signals";
import {
  OrigamiTreeGroup,
  OrigamiTreeItem,
  OrigamiTreeItemToggle,
  OrigamiTreeMultiple,
  OrigamiTreeMultipleOptions,
  OrigamiTreeSingle,
  OrigamiTreeSingleOptions,
} from "@loozo/origami-ui/tree";

// TR11 and TR17. `ul[acceptanceReplacedTree]` composes the Single root through `hostDirectives`,
// exposing its own `value`, `expanded` and `disabled` as decoys while a factory supplies the
// effective Options from the fixture's signals (only the upper Options are replaced).
// `ul[acceptanceFormTree]` is the form composer: it declares its own `value` model and `disabled`
// input, which `[formField]` binds, passes them to a Multiple root as Options, and delegates
// `focus()` and `touch`. `acceptance-tree-children` declares a Group in a child component of its
// item, retained or lazily rendered.

/** Prints a selection: `none` for null or an empty array, else the values joined by commas. */
export function describeTree(value: string | null | readonly string[]): string {
  if (value === null) {
    return "none";
  }

  if (typeof value === "string") {
    return value;
  }

  if (value.length === 0) {
    return "none";
  }

  return value.join(",");
}

/** The section's effective replacement Single Options. */
export abstract class ReplacementTree {
  abstract readonly replacedValue: WritableSignal<string | null>;
  abstract readonly replacedExpanded: WritableSignal<readonly string[]>;
  abstract readonly replacedDisabled: WritableSignal<boolean>;
}

/** A composer whose effective Options come from a factory, its exposed own inputs decoys. */
@Component({
  selector: "ul[acceptanceReplacedTree]",
  imports: [OrigamiTreeItem, OrigamiTreeGroup],
  hostDirectives: [
    {
      directive: OrigamiTreeSingle,
      inputs: ["value", "expanded", "disabled"],
      outputs: ["valueChange", "expandedChange"],
    },
  ],
  providers: [
    OrigamiTreeSingleOptions.provideFactory(() => {
      const replacement = inject(ReplacementTree);

      return {
        value: replacement.replacedValue,
        expanded: replacement.replacedExpanded,
        disabled: replacement.replacedDisabled.asReadonly(),
      };
    }),
  ],
  styles: `
    :host {
      display: block;
    }
  `,
  template: `
    <li ogTreeItem value="r-branch" data-testid="r-branch">
      Replaced branch
      <ul ogTreeGroup data-testid="r-branch-group">
        <li ogTreeItem value="r-child" data-testid="r-child">Replaced child</li>
      </ul>
    </li>
    <li ogTreeItem value="r-leaf" data-testid="r-leaf">Replaced leaf</li>
  `,
})
export class ReplacedTree {}

/**
 * A form composer: its own `value` model and `disabled` input, which `[formField]` binds, drive
 * a Multiple root through replacement Options; it delegates `focus()` and `touch`.
 */
@Component({
  selector: "ul[acceptanceFormTree]",
  imports: [OrigamiTreeItem],
  hostDirectives: [OrigamiTreeMultiple],
  providers: [
    OrigamiTreeMultipleOptions.provideFactory(() => {
      const composer = inject(FormTree);

      return {
        value: composer.value,
        expanded: composer.expanded,
        disabled: composer.disabled,
      };
    }),
  ],
  styles: `
    :host {
      display: block;
    }
  `,
  template: `
    <li ogTreeItem value="red" data-testid="form-red">Red</li>
    <li ogTreeItem value="blue" data-testid="form-blue">Blue</li>
  `,
})
export class FormTree implements FormValueControl<readonly string[]> {
  readonly value = model<readonly string[]>([]);
  readonly disabled = input(false);
  readonly touch = output<void>();
  readonly expanded = signal<readonly string[]>([]);
  readonly #tree = inject(OrigamiTreeMultiple);

  constructor() {
    const subscription = this.#tree.touch.subscribe(() => {
      this.touch.emit();
    });

    inject(DestroyRef).onDestroy(() => {
      subscription.unsubscribe();
    });
  }

  focus(options?: FocusOptions): void {
    this.#tree.focus(options);
  }
}

/** A Group declared in a child component of its item, retained or lazily rendered. */
@Component({
  selector: "acceptance-tree-children",
  imports: [OrigamiTreeGroup, OrigamiTreeItem],
  template: `
    <ul ogTreeGroup #group="ogTreeGroup" [attr.data-testid]="branch() + '-group'">
      @if (!lazy() || group.state.open()) {
        <li ogTreeItem [value]="branch() + '-file'" [attr.data-testid]="branch() + '-file'">
          File of {{ branch() }}
        </li>
      }
    </ul>
  `,
})
export class TreeChildren {
  readonly branch = input.required<string>();
  readonly lazy = input(false);
}

/** One row rendered from its own child component template, for ordering across views. */
@Component({
  selector: "acceptance-tree-row",
  imports: [OrigamiTreeItem],
  template: `
    <li ogTreeItem [value]="value()" [attr.aria-label]="value()" [attr.data-testid]="value()">
      Row {{ value() }}
    </li>
  `,
})
export class TreeRow {
  readonly value = input.required<string>();
}

/** Clicks its next sibling element from `ngOnInit`, in the browser: input during a first update. */
@Directive({ selector: "[acceptanceClickNextOnInit]" })
export class ClickNextOnInit {
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #browser = isPlatformBrowser(inject(PLATFORM_ID));

  ngOnInit(): void {
    const next = this.#element.nextElementSibling;

    if (this.#browser && next instanceof HTMLElement) {
      next.click();
    }
  }
}

/**
 * A branch's Toggle and Group in a child component of the item: a directive before the Toggle
 * clicks it during the component's first update, after Angular attached the Toggle's listener and
 * before the Toggle and the Group register.
 */
@Component({
  selector: "acceptance-early-toggle",
  imports: [ClickNextOnInit, OrigamiTreeItemToggle, OrigamiTreeGroup, OrigamiTreeItem],
  template: `
    <span acceptanceClickNextOnInit></span>
    <button ogTreeItemToggle aria-label="Toggle early branch" data-testid="e-toggle">▸</button>
    Early branch
    <ul ogTreeGroup data-testid="e-group">
      <li ogTreeItem value="e-child" aria-label="Early child" data-testid="e-child">Early child</li>
    </ul>
  `,
})
export class EarlyToggle {}

/** A Single root whose replacement value refuses `t-b` by throwing from its setter. */
@Component({
  selector: "ul[acceptanceThrowingTree]",
  imports: [TreeRow],
  hostDirectives: [OrigamiTreeSingle],
  providers: [
    OrigamiTreeSingleOptions.provideFactory(() => {
      const composer = inject(ThrowingTree);

      return { value: composer.value, expanded: signal([]), disabled: signal(false) };
    }),
  ],
  template: `
    <acceptance-tree-row value="t-a" />
    <acceptance-tree-row value="t-b" />
  `,
})
export class ThrowingTree {
  readonly chosen = signal<string | null>(null);
  readonly value = linkedSignal(() => this.chosen(), {
    set: (value: string | null) => {
      if (value === "t-b") {
        throw new Error("refused t-b");
      }

      this.chosen.set(value);
    },
  });
}
