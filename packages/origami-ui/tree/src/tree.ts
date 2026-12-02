import {
  DestroyRef,
  Directive,
  ErrorHandler,
  Injector,
  Service,
  afterNextRender,
  computed,
  inject,
} from "@angular/core";
import type { Provider, Signal, WritableSignal } from "@angular/core";
import { FORM_FIELD } from "@angular/forms/signals";
import {
  ɵOrigamiRovingFocusContext,
  ɵOrigamiRovingFocusOptions,
  ɵTypeaheadBuffer,
  ɵdocumentOrder,
  ɵrequestMultipleSelection,
} from "@loozo/origami-ui/collection";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { Subject } from "rxjs";

/** Whether `element` has focus now: its root node's active element. Browser only. */
export function hasFocus(element: HTMLElement): boolean {
  const root = element.getRootNode();

  return "activeElement" in root && root.activeElement === element;
}

/**
 * Configuration of `ɵOrigamiTreeRoot`, supplied by the Single or Multiple root directive that
 * composes it. Package-private.
 */
export abstract class TreeRootOptions {
  /** Blocks every user write, selection and expansion. */
  abstract readonly disabled: Signal<boolean>;
  /** The expanded branch values, written by the Tree's expansion requests. */
  abstract readonly expanded: WritableSignal<readonly string[]>;
  /** The selected values: Single's value as one entry, or none; Multiple's array. */
  abstract readonly selection: Signal<readonly string[]>;
  /** Multiple's value model, which ranges, Ctrl/Meta+A and the anchor write; null for Single. */
  abstract readonly multiple: WritableSignal<readonly string[]> | null;
  /** A click, Enter or Space on an item: Single selects its value, Multiple toggles it. */
  abstract activate(value: string): void;

  /**
   * Provides the root Options beside the composed root.
   * @param factory - Runs in the root's injection context the first time the root reads it.
   * @returns A one-provider local array.
   */
  static provideFactory(factory: () => TreeRootOptions): Provider[] {
    return [{ provide: TreeRootOptions, useFactory: factory }];
  }
}

/**
 * One of a root's own items, as the item's Context registers it: the facts the root's key,
 * range and anchor rules read at event time.
 */
export interface TreeItemRecord {
  readonly element: HTMLElement;
  /** The effective value, read live. */
  readonly value: Signal<string>;
  /** The nearest item of the same root, or null at level 1. */
  readonly parent: TreeItemRecord | null;
  /** No ancestor item is collapsed. */
  readonly visible: Signal<boolean>;
  /** The root's, its own or an ancestor item's disabled state. */
  readonly disabled: Signal<boolean>;
  /** Its own `focusableWhenDisabled`. */
  readonly focusableWhenDisabled: Signal<boolean>;
  /** A Group is registered under it. */
  readonly branch: Signal<boolean>;
  /** A branch whose value is in the root's expanded set. */
  readonly expanded: Signal<boolean>;
}

/** Whether a record can take focus: visible, and enabled or focusable while disabled. */
function reachable(record: TreeItemRecord): boolean {
  return record.visible() && (!record.disabled() || record.focusableWhenDisabled());
}

/** Whether a record takes activations and range writes: visible and enabled. */
function eligible(record: TreeItemRecord): boolean {
  return record.visible() && !record.disabled();
}

/** Whether a key event's modifiers are exactly the listed ones. */
function modifiersAre(event: KeyboardEvent, { shift = false, ctrlOrMeta = false } = {}): boolean {
  const ctrlOrMetaHeld = event.ctrlKey || event.metaKey;

  return !event.altKey && event.shiftKey === shift && ctrlOrMetaHeld === ctrlOrMeta;
}

/** Whether `key` is one printable character other than Space. */
function printable(key: string): boolean {
  return key !== " " && /^.$/su.test(key);
}

@Service({ autoProvided: false })
export class TreeContext {
  readonly #options = injectDeferred(TreeRootOptions);
  readonly #binding = inject(FORM_FIELD, { self: true, optional: true });
  readonly #touches = new Subject<void>();
  /** This root's own items, by element; foreign roving members aren't. */
  readonly #items = new Map<HTMLElement, TreeItemRecord>();
  readonly #typeahead = new ɵTypeaheadBuffer();
  /** Multiple's anchor: the item of the last plain or Ctrl/Meta click, Enter or Space. */
  #anchor: TreeItemRecord | null = null;
  readonly #injector = inject(Injector);
  readonly #errorHandler = inject(ErrorHandler);
  /** Input waiting for its parts to register, in arrival order, until the next render. */
  readonly #pending: (() => void)[] = [];
  #destroyed = false;

  readonly disabled = computed(() => this.#options().disabled());
  readonly expanded = computed(() => this.#options().expanded());
  readonly selection = computed(() => this.#options().selection());
  /** Emits synchronously when focus leaves the root's element; only the mode roots report it. */
  readonly touches = this.#touches.asObservable();
  /**
   * This root's own roving focus, provided on its element. Items reach it only through this
   * Context, never by injecting the roving token, so an item always joins its own root's.
   */
  readonly roving = inject(ɵOrigamiRovingFocusContext, { self: true });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
    });
  }

  /**
   * @internal Records one of this root's own items until `destroyRef` runs; called from the
   * item's `ngOnInit`.
   */
  registerItem(record: TreeItemRecord, destroyRef: DestroyRef): void {
    if (destroyRef.destroyed) {
      return;
    }

    this.#items.set(record.element, record);
    destroyRef.onDestroy(() => {
      if (this.#items.get(record.element) === record) {
        this.#items.delete(record.element);
      }

      if (this.#anchor === record) {
        this.#anchor = null;
      }
    });
  }

  /** Whether `record` is one of this root's registered items. */
  registered(record: TreeItemRecord): boolean {
    return this.#items.get(record.element) === record;
  }

  /**
   * Runs `handle` at once while `ready()` holds and no earlier input waits. Angular can attach
   * native listeners while it claims an incremental view, before the first update sets bindings
   * and registers the Tree's parts: input that reaches a part in that window, and any input after
   * it while it waits, joins one queue per root and runs at the next render in arrival order,
   * each entry only if its `ready()` holds by then (`deferred` is true).
   */
  whenReady(ready: () => boolean, handle: (deferred: boolean) => void): void {
    if (this.#destroyed) {
      return;
    }

    const waiting = this.#pending.length > 0;

    if (!waiting && ready()) {
      handle(false);

      return;
    }

    this.#pending.push(() => {
      if (ready()) {
        handle(true);
      }
    });

    if (waiting) {
      return;
    }

    afterNextRender({ mixedReadWrite: () => this.#flushPending() }, { injector: this.#injector });
  }

  /** Whether `element` is one of this root's own registered items. */
  owns(element: HTMLElement): boolean {
    return this.#items.has(element);
  }

  /** Whether user selection writes apply: not disabled and not readonly through `[formField]`. */
  writable(): boolean {
    const formReadonly = this.#binding?.state().readonly() ?? false;

    return !this.#destroyed && !this.disabled() && !formReadonly;
  }

  /**
   * Adds or removes one branch's value in the expanded set, reading the current array; writes
   * nothing when it wouldn't change, after destruction or while the root is disabled. The caller
   * has applied the item's own policy.
   */
  requestExpansion(value: string, expanded: boolean): void {
    if (this.#destroyed || this.disabled()) {
      return;
    }

    ɵrequestMultipleSelection(this.#options().expanded, value, expanded);
  }

  /** Focus left the root's element. */
  left(): void {
    this.#touches.next();
  }

  /**
   * An activation on an item: a click, or Enter or Space on its host. An item that isn't
   * eligible only takes focus, if it can. Otherwise it takes focus, then, if it is still
   * registered, visible and enabled, Single selects it; Multiple toggles it and makes it the
   * anchor, or with `range` adds every eligible item from the anchor to it.
   */
  activate(record: TreeItemRecord, range: boolean): void {
    if (this.#destroyed) {
      return;
    }

    if (!this.registered(record) || !eligible(record)) {
      if (reachable(record)) {
        record.element.focus();
      }

      return;
    }

    record.element.focus();

    // Its focus handlers may have removed, hidden or disabled it.
    if (!this.registered(record) || !eligible(record)) {
      return;
    }

    const multiple = this.#options().multiple;

    if (multiple === null) {
      if (this.writable()) {
        this.#options().activate(record.value());
      }

      return;
    }

    if (range) {
      this.#extend(multiple, record);

      return;
    }

    this.#anchor = record;

    if (this.writable()) {
      this.#options().activate(record.value());
    }
  }

  /**
   * A Toggle's click: an eligible branch takes focus, then, if it is still registered, visible,
   * enabled and a branch, toggles its expansion. A leaf's or a disabled item's only focuses it,
   * if it can.
   */
  toggle(record: TreeItemRecord): void {
    if (this.#destroyed) {
      return;
    }

    const toggles = (): boolean => this.registered(record) && eligible(record) && record.branch();

    if (!toggles()) {
      if (this.registered(record) && reachable(record)) {
        record.element.focus();
      }

      return;
    }

    record.element.focus();

    if (toggles()) {
      this.requestExpansion(record.value(), !record.expanded());
    }
  }

  /**
   * An item host's own keydown, live: the item ignores bubbled, replayed, cancelled and
   * composing keys before calling it.
   */
  keydown(record: TreeItemRecord, event: KeyboardEvent): void {
    if (!this.registered(record)) {
      return;
    }

    const { key } = event;
    const unmodified = modifiersAre(event);
    const isVertical = key === "ArrowDown" || key === "ArrowUp";
    const isMove = isVertical || key === "Home" || key === "End";

    if (isMove && unmodified) {
      this.#typeahead.reset();
      this.roving.keydown(record.element, event);

      return;
    }

    const multiple = this.#options().multiple;
    // The Tree's own commands start only from an item that can still take focus: a listener that
    // ran before this one may have collapsed an ancestor, leaving the focused item hidden until
    // focus repair. The key is still handled, so its default stays prevented.
    const fromReachable = reachable(record);

    if (isVertical && multiple !== null && modifiersAre(event, { shift: true })) {
      event.preventDefault();
      this.#typeahead.reset();

      if (fromReachable) {
        this.#shiftMove(multiple, record, key === "ArrowDown");
      }

      return;
    }

    const isHorizontal = key === "ArrowRight" || key === "ArrowLeft";

    if (isHorizontal && unmodified) {
      event.preventDefault();
      this.#typeahead.reset();

      if (!fromReachable) {
        return;
      }

      const rtl = this.#rtl(record.element);
      const forward = (key === "ArrowRight") !== rtl;

      if (forward) {
        this.#forward(record);
      } else {
        this.#back(record);
      }

      return;
    }

    const isStar = key === "*" && !event.altKey && !event.ctrlKey && !event.metaKey;

    if (isStar) {
      event.preventDefault();
      this.#typeahead.reset();

      if (fromReachable) {
        this.#expandSiblings(record);
      }

      return;
    }

    if (key === "Enter" && unmodified) {
      event.preventDefault();
      this.#typeahead.reset();

      if (fromReachable && !event.repeat) {
        this.activate(record, false);
      }

      return;
    }

    if (key === " " && unmodified) {
      event.preventDefault();

      if (!fromReachable) {
        return;
      }

      if (this.#typeahead.running(event.timeStamp)) {
        this.#search(record, key, event.timeStamp);

        return;
      }

      if (!event.repeat) {
        this.activate(record, false);
      }

      return;
    }

    const isSelectAll =
      multiple !== null &&
      (key === "a" || key === "A") &&
      modifiersAre(event, { ctrlOrMeta: true });

    if (isSelectAll) {
      event.preventDefault();
      this.#typeahead.reset();

      // A held chord's repeats would alternate between selecting and deselecting.
      if (fromReachable && !event.repeat) {
        this.#selectAll(multiple);
      }

      return;
    }

    const typed = printable(key) && !event.altKey && !event.ctrlKey && !event.metaKey;

    if (typed) {
      event.preventDefault();

      if (fromReachable) {
        this.#search(record, key, event.timeStamp);
      }
    }
  }

  /**
   * Runs the waiting input in arrival order. An entry stays queued while it runs, so input it
   * causes waits behind the older entries; one that throws is reported and the rest still run.
   */
  #flushPending(): void {
    while (this.#pending.length > 0 && !this.#destroyed) {
      const run = this.#pending[0];

      try {
        run();
      } catch (error) {
        this.#errorHandler.handleError(error);
      }

      this.#pending.shift();
    }
  }

  /** This root's own registered items in current DOM order. */
  #ordered(): TreeItemRecord[] {
    const ordered = [...this.#items.values()];

    ordered.sort((left, right) => ɵdocumentOrder(left.element, right.element));

    return ordered;
  }

  #rtl(element: HTMLElement): boolean {
    const view = element.ownerDocument.defaultView;

    if (view === null) {
      return false;
    }

    return view.getComputedStyle(element).direction === "rtl";
  }

  /** Right in LTR: expand a closed enabled branch, or enter an open one's first reachable child. */
  #forward(record: TreeItemRecord): void {
    if (!record.branch()) {
      return;
    }

    if (!record.expanded()) {
      if (!record.disabled()) {
        this.requestExpansion(record.value(), true);
      }

      return;
    }

    for (const item of this.#ordered()) {
      if (item.parent === record && reachable(item)) {
        item.element.focus();

        return;
      }
    }
  }

  /** Left in LTR: collapse an open enabled branch, else move to a reachable parent. */
  #back(record: TreeItemRecord): void {
    const collapses = record.expanded() && !record.disabled();

    if (collapses) {
      this.requestExpansion(record.value(), false);

      return;
    }

    const parent = record.parent;

    if (parent !== null && this.registered(parent) && reachable(parent)) {
      parent.element.focus();
    }
  }

  /**
   * `*`: expands every visible enabled sibling branch, appending their values in DOM order, in
   * one write.
   */
  #expandSiblings(record: TreeItemRecord): void {
    if (this.#destroyed || this.disabled()) {
      return;
    }

    const current = this.#options().expanded();
    const added: string[] = [];

    for (const item of this.#ordered()) {
      const expandable =
        item.parent === record.parent && item.visible() && item.branch() && !item.disabled();
      const value = item.value();

      if (expandable && !current.includes(value) && !added.includes(value)) {
        added.push(value);
      }
    }

    if (added.length > 0) {
      this.#options().expanded.set([...current, ...added]);
    }
  }

  /**
   * Shift+Down or Shift+Up in Multiple: focuses the next or previous reachable item without
   * wrapping, then, only if it took focus and is still registered, visible and enabled, adds its
   * value. The anchor doesn't move.
   */
  #shiftMove(
    multiple: WritableSignal<readonly string[]>,
    record: TreeItemRecord,
    down: boolean,
  ): void {
    const ordered = this.#ordered();
    const start = ordered.indexOf(record);
    let step = -1;

    if (down) {
      step = 1;
    }

    let target: TreeItemRecord | null = null;

    for (let index = start + step; index >= 0 && index < ordered.length; index += step) {
      if (reachable(ordered[index])) {
        target = ordered[index];

        break;
      }
    }

    if (target === null) {
      return;
    }

    target.element.focus();

    const lands = hasFocus(target.element) && this.registered(target) && eligible(target);

    if (lands && this.writable()) {
      ɵrequestMultipleSelection(multiple, target.value(), true);
    }
  }

  /**
   * Shift+click in Multiple: adds every eligible item from a usable anchor to `record`, inclusive,
   * in DOM order, keeping every other value; without one, adds `record` and makes it the anchor.
   */
  #extend(multiple: WritableSignal<readonly string[]>, record: TreeItemRecord): void {
    const anchor = this.#anchor;
    const usable = anchor !== null && this.registered(anchor) && anchor.visible();

    if (!usable) {
      this.#anchor = record;

      if (this.writable()) {
        ɵrequestMultipleSelection(multiple, record.value(), true);
      }

      return;
    }

    if (!this.writable()) {
      return;
    }

    const ordered = this.#ordered();
    const from = ordered.indexOf(anchor);
    const to = ordered.indexOf(record);
    const first = Math.min(from, to);
    const last = Math.max(from, to);
    const current = multiple();
    const added: string[] = [];

    for (let index = first; index <= last; index += 1) {
      const item = ordered[index];
      const value = item.value();

      if (eligible(item) && !current.includes(value) && !added.includes(value)) {
        added.push(value);
      }
    }

    if (added.length > 0) {
      multiple.set([...current, ...added]);
    }
  }

  /**
   * Ctrl/Meta+A in Multiple: over the visible enabled items, removes exactly their values when
   * every one is selected, else appends the missing ones in DOM order. One write at most.
   */
  #selectAll(multiple: WritableSignal<readonly string[]>): void {
    if (!this.writable()) {
      return;
    }

    const values: string[] = [];

    for (const item of this.#ordered()) {
      const value = item.value();

      if (eligible(item) && !values.includes(value)) {
        values.push(value);
      }
    }

    if (values.length === 0) {
      return;
    }

    const current = multiple();
    const missing: string[] = [];

    for (const value of values) {
      if (!current.includes(value)) {
        missing.push(value);
      }
    }

    if (missing.length > 0) {
      multiple.set([...current, ...missing]);

      return;
    }

    const remaining: string[] = [];

    for (const value of current) {
      if (!values.includes(value)) {
        remaining.push(value);
      }
    }

    multiple.set(remaining);
  }

  /** Typeahead: focuses the next item whose text starts with the buffer; selection doesn't move. */
  #search(record: TreeItemRecord, character: string, time: number): void {
    const text = this.#typeahead.add(character, time);

    this.roving.search(text, record.element)?.focus();
  }
}

/** Locally provided readonly facade for the nearest Single or Multiple root; nested roots have independent owners. */
@Service({ autoProvided: false })
export class OrigamiTreeState {
  readonly #context = inject(TreeContext);

  /**
   * The effective expanded branch values, in the root's own order, including values no mounted
   * item has. No writable alias is exposed.
   */
  readonly expanded: Signal<readonly string[]> = this.#context.expanded;
  /** Effective root disabled policy. External Options/model writes remain authoritative while disabled. */
  readonly disabled: Signal<boolean> = this.#context.disabled;
}

/**
 * @internal Package-private shared Tree root, composed by the Single and Multiple roots and
 * configured by the root Options they supply. It provides the Context, the State and the roving
 * focus its items read: vertical, without wrapping, its tab stop held by the focused item, else
 * the first visible enabled selected item in DOM order, else the first visible enabled item, else
 * the first visible focusable disabled item. Static `role="tree"` (a consumer's static `role`
 * overrides it). Not an application API.
 */
@Directive({
  providers: [
    TreeContext,
    OrigamiTreeState,
    ɵOrigamiRovingFocusContext,
    ɵOrigamiRovingFocusOptions.provideFactory(() => {
      const context = inject(TreeContext);

      return {
        orientation: computed<"vertical">(() => "vertical"),
        preferred: context.selection,
        rovingTabIndex: true,
        wrap: false,
      };
    }),
  ],
  host: { role: "tree" },
})
export class ɵOrigamiTreeRoot {}
