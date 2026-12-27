import { DOCUMENT, Service, inject, untracked } from "@angular/core";
import type { DestroyRef, Signal } from "@angular/core";
import { ɵdocumentOrder } from "@loozo/origami-ui/collection";
import { ɵOrigamiMenuBarLink } from "@loozo/origami-ui/menu";
import type { ɵOrigamiMenuRoot } from "@loozo/origami-ui/menu";
import { ɵdeepActiveElement } from "@loozo/origami-ui/utils";

/**
 * What a menubar control registers from its `ngOnInit`: its trigger element, the live disabled
 * state and disabled focusability of the Button Options on it, read at the event, and its Menu.
 */
export interface MenubarRegistration {
  readonly element: HTMLElement;
  readonly disabled: Signal<boolean>;
  readonly focusable: Signal<boolean>;
  readonly menu: ɵOrigamiMenuRoot;
}

/** Whether a move can reach `control`: enabled, or disabled but focusable, read live. */
function reachable(control: MenubarRegistration): boolean {
  return !untracked(control.disabled) || untracked(control.focusable);
}

/** A point in viewport coordinates. */
type Point = { readonly x: number; readonly y: number };

/**
 * The private owner of one menubar, provided by `ogMenubar`: its trigger registrations and the
 * switch between its menus. Every user opening of one of its menus runs `opening` inside Menu's
 * opening, which closes the bar's other open menus; arrows in a menu that Menu doesn't
 * use, the triggers' keys while a menu is open and a mouse moving over a trigger while one is open
 * reach it too. It never writes a Menu's `open`: it runs the Menus' own operations through their
 * `ɵOrigamiMenuRoot`. The roving tab stop is the roving focus's, provided beside it.
 */
@Service({ autoProvided: false })
export class MenubarContext extends ɵOrigamiMenuBarLink {
  readonly #document = inject(DOCUMENT);
  readonly #controls = new Set<MenubarRegistration>();
  /** The mouse's last position over the bar's triggers, null until it moves over one and once it leaves one for real. */
  #pointer: Point | null = null;

  /** Registers a control and links its Menu to this bar; `destroyRef` removes both. */
  register(control: MenubarRegistration, destroyRef: DestroyRef): void {
    control.menu.link(this, destroyRef);
    destroyRef.onDestroy(() => this.#controls.delete(control));
    this.#controls.add(control);
  }

  /**
   * One fixed sequence, inside `destination`'s opening: move focus to the destination trigger and
   * require it to land there, close the other open menus without moving focus, then refuse if
   * replaced Options kept one open, or if the destination became disabled, as when the control that
   * lost focus committed form state.
   */
  override opening(destination: ɵOrigamiMenuRoot): boolean {
    const target = this.#controlOf(destination);

    if (target === null || !this.#focus(target)) {
      return false;
    }

    this.#closeOpen(destination);

    return !this.anyOpen(destination) && !untracked(target.disabled);
  }

  /**
   * The next or previous trigger from `menu`'s in document order, wrapping, skipping disabled ones
   * that aren't focusable: an enabled one opens on its first item, whose opening switches; a
   * focusable disabled one takes focus and closes the open menus.
   */
  override step(menu: ɵOrigamiMenuRoot, direction: "next" | "previous"): void {
    const from = this.#controlOf(menu);

    if (from === null) {
      return;
    }

    const target = this.#neighbour(from, direction);

    if (target !== null) {
      this.#go(target, "first");
    }
  }

  /** Tab left `menu`'s tree: the bar's other requested-open menus close, focus staying put. */
  override exited(menu: ɵOrigamiMenuRoot): void {
    this.#closeOpen(menu);
  }

  /** Tab or Shift+Tab on a trigger: every requested-open menu of the bar closes, focus staying put. */
  tabbed(): void {
    this.#closeOpen(null);
  }

  /** Whether one of the bar's menus but `except` is requested open. */
  anyOpen(except: ɵOrigamiMenuRoot | null = null): boolean {
    for (const { menu } of this.#controls) {
      if (menu !== except && untracked(menu.open)) {
        return true;
      }
    }

    return false;
  }

  /**
   * A key on `from`'s trigger while one of the bar's menus is requested open. ArrowLeft and
   * ArrowRight (by the trigger's computed direction), Home and End, with the roving focus's ignored
   * keys (Alt, Ctrl, Meta, Shift, `defaultPrevented`, IME composition), pick the destination from the
   * live registrations and switch to it with the same sequence as `step`: an enabled
   * destination opens without an item request, a focusable disabled one takes focus and closes the
   * open menus. The key is prevented.
   * @returns Whether the bar took the key; otherwise the roving focus handles it as usual.
   */
  keydown(from: MenubarRegistration, event: KeyboardEvent): boolean {
    const isIgnored =
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey;

    if (isIgnored || !this.anyOpen()) {
      return false;
    }

    const view = from.element.ownerDocument.defaultView;
    const isRightToLeft = view !== null && view.getComputedStyle(from.element).direction === "rtl";
    let move: "next" | "previous" | "first" | "last" | null = null;

    if (event.key === "Home") {
      move = "first";
    } else if (event.key === "End") {
      move = "last";
    } else if (event.key === "ArrowRight") {
      move = "next";

      if (isRightToLeft) {
        move = "previous";
      }
    } else if (event.key === "ArrowLeft") {
      move = "previous";

      if (isRightToLeft) {
        move = "next";
      }
    }

    if (move === null) {
      return false;
    }

    event.preventDefault();

    let target: MenubarRegistration | null;

    if (move === "first" || move === "last") {
      target = this.#edge(move);
    } else {
      target = this.#neighbour(from, move);
    }

    if (target !== null && target !== from) {
      this.#go(target, null);
    }

    return true;
  }

  /**
   * A mouse `pointermove` on `control`: one at the bar's last recorded position isn't movement.
   * Movement over an enabled trigger whose menu is closed, while another of the bar's menus is
   * requested open, opens its menu without an item request, which switches.
   */
  hovered(control: MenubarRegistration, event: PointerEvent): void {
    if (event.pointerType !== "mouse") {
      return;
    }

    const last = this.#pointer;
    const isStill = last !== null && last.x === event.clientX && last.y === event.clientY;

    if (isStill) {
      return;
    }

    this.#pointer = { x: event.clientX, y: event.clientY };

    if (untracked(control.disabled) || untracked(control.menu.open) || !this.anyOpen()) {
      return;
    }

    control.menu.enter(null, "pointer");
  }

  /**
   * A mouse `pointerleave` on a trigger: from a position other than the recorded one, the mouse
   * moved away, so the position is forgotten and coming back to it is movement; at that position,
   * the layout moved under a still cursor.
   */
  departed(event: PointerEvent): void {
    const last = this.#pointer;

    if (
      event.pointerType === "mouse" &&
      last !== null &&
      (last.x !== event.clientX || last.y !== event.clientY)
    ) {
      this.#pointer = null;
    }
  }

  /**
   * Switches to `target`: an enabled one opens through its own opening, requesting `edge`; a
   * focusable disabled one settles.
   */
  #go(target: MenubarRegistration, edge: "first" | null): void {
    if (!untracked(target.disabled)) {
      target.menu.enter(edge, "keyboard");

      return;
    }

    this.#settle(target);
  }

  /** The next or previous trigger a move can reach from `from`, wrapping; null when there's none. */
  #neighbour(
    from: MenubarRegistration,
    direction: "next" | "previous",
  ): MenubarRegistration | null {
    const ordered = this.#ordered();
    const count = ordered.length;
    const index = ordered.indexOf(from);

    if (index === -1) {
      return null;
    }

    let delta = 1;

    if (direction === "previous") {
      delta = -1;
    }

    for (let offset = 1; offset < count; offset += 1) {
      const candidate = ordered[(index + delta * offset + count) % count];

      if (reachable(candidate)) {
        return candidate;
      }
    }

    return null;
  }

  /** The first or last trigger a move can reach, in document order; null when there's none. */
  #edge(edge: "first" | "last"): MenubarRegistration | null {
    const ordered = this.#ordered();

    if (edge === "last") {
      ordered.reverse();
    }

    for (const candidate of ordered) {
      if (reachable(candidate)) {
        return candidate;
      }
    }

    return null;
  }

  /**
   * A focusable disabled destination takes focus, and once it has it the other open menus close
   * without moving focus again.
   */
  #settle(target: MenubarRegistration): void {
    if (this.#focus(target)) {
      this.#closeOpen(target.menu);
    }
  }

  /** Focuses `target`'s trigger if it isn't focused. Returns whether it has focus. */
  #focus({ element }: MenubarRegistration): boolean {
    if (ɵdeepActiveElement(this.#document) !== element) {
      element.focus();
    }

    return ɵdeepActiveElement(this.#document) === element;
  }

  /** Closes every requested-open menu but `except`'s, without moving focus. */
  #closeOpen(except: ɵOrigamiMenuRoot | null): void {
    for (const { menu } of this.#ordered()) {
      if (menu !== except && untracked(menu.open)) {
        menu.closeTree();
      }
    }
  }

  #controlOf(menu: ɵOrigamiMenuRoot): MenubarRegistration | null {
    for (const control of this.#controls) {
      if (control.menu === menu) {
        return control;
      }
    }

    return null;
  }

  /** Registered controls in current document order. */
  #ordered(): MenubarRegistration[] {
    const ordered = [...this.#controls];

    ordered.sort((left, right) => ɵdocumentOrder(left.element, right.element));

    return ordered;
  }
}
