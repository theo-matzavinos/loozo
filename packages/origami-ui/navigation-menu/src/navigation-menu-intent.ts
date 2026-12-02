import { ErrorHandler, inject } from "@angular/core";
import { ɵinsideGraceArea } from "@loozo/origami-ui/popover";
import type { ɵGracePoint } from "@loozo/origami-ui/popover";
import type { NavigationMenuContext, NavigationMenuDecision } from "./navigation-menu";
import type { NavigationMenuItemContext } from "./navigation-menu-item";

/** The largest delay `setTimeout` honors, in milliseconds. */
const MAX_DELAY = 2_147_483_647;

type Timer = ReturnType<typeof setTimeout>;

/**
 * A pointer by its type and ID: an emulated touch can reuse the mouse's ID (Firefox gives both 0),
 * and it is still another pointer.
 */
type PointerIdentity = { readonly id: number; readonly type: string };

/** A scheduled hover open: the closed decision and the Trigger element it started under. */
type Pending = {
  readonly decision: NavigationMenuDecision;
  readonly item: NavigationMenuItemContext;
  readonly trigger: HTMLElement;
  readonly timer: Timer;
};

/**
 * A 0 `closeDelay` leave of a hover decision straight onto another enabled Trigger: that Trigger's
 * `pointerenter` switches, or closes the decision if it doesn't; a timer closes it if no enter
 * comes, and re-entering the decision's own Trigger or Panel ends it.
 */
type HandOver = { readonly decision: NavigationMenuDecision; readonly timer: Timer };

/** A scheduled close of a hover decision. */
type Closing = { readonly decision: NavigationMenuDecision; readonly timer: Timer };

/**
 * The corridor captured when a hovering pointer left the open item's Trigger toward its Panel: the
 * decision, the parts and the pointer it belongs to, and a Trigger entered on the way that waits.
 */
type Corridor = {
  readonly decision: NavigationMenuDecision;
  readonly trigger: HTMLElement;
  readonly panel: HTMLElement;
  readonly pointer: PointerIdentity;
  readonly polygon: readonly ɵGracePoint[];
  waiting: { readonly item: NavigationMenuItemContext; readonly trigger: HTMLElement } | null;
};

/** The last position of a hovering pointer, and the element it was over. */
type Position = {
  readonly pointer: PointerIdentity;
  readonly point: ɵGracePoint;
  readonly target: EventTarget | null;
};

/**
 * The corridor from `origin`, the pointer's last position over the Trigger, to the Panel's
 * rectangle: their convex hull, so it holds only travel toward the Panel. A boundary event carries
 * the position after the move, which can't serve as the origin: it would always lie inside.
 */
function corridorArea(origin: ɵGracePoint, panel: DOMRect): ɵGracePoint[] {
  const points = [
    origin,
    { x: panel.left, y: panel.top },
    { x: panel.right, y: panel.top },
    { x: panel.right, y: panel.bottom },
    { x: panel.left, y: panel.bottom },
  ].sort((left, right) => left.x - right.x || left.y - right.y);
  const turn = (a: ɵGracePoint, b: ɵGracePoint, c: ɵGracePoint) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const chain = (ordered: readonly ɵGracePoint[]) => {
    const hull: ɵGracePoint[] = [];

    for (const point of ordered) {
      while (hull.length >= 2 && turn(hull[hull.length - 2], hull[hull.length - 1], point) <= 0) {
        hull.pop();
      }

      hull.push(point);
    }

    hull.pop();
    return hull;
  };

  return [...chain(points), ...chain([...points].reverse())];
}

/** A mouse or pen: touch never hovers, its tap is a click. */
function hovering(event: PointerEvent): boolean {
  return event.pointerType === "mouse" || event.pointerType === "pen";
}

function identity(event: PointerEvent): PointerIdentity {
  return { id: event.pointerId, type: event.pointerType };
}

function samePointer(event: Event, pointer: PointerIdentity): boolean {
  return (
    event instanceof PointerEvent &&
    event.pointerId === pointer.id &&
    event.pointerType === pointer.type
  );
}

function contained(element: Element | null, target: EventTarget | null): boolean {
  return target instanceof Node && element !== null && element.contains(target);
}

/** Validates an effective delay; 0 acts at once and fractions truncate as `setTimeout` does. */
function validDelay(value: number, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_DELAY) {
    throw new RangeError(
      `Navigation menu ${name} must be a finite number of milliseconds between 0 and ${MAX_DELAY}.`,
    );
  }

  return value;
}

/**
 * Mouse and pen hover intent of one Navigation menu root. Resting on a Trigger with no item open
 * opens it after `openDelay`; with one open, entering another Trigger switches at once, unless
 * focus is inside the open panel or the pointer travels the corridor toward it. A `hover` decision
 * closes `closeDelay` after the pointer leaves its Trigger, Panel and corridor; a `sticky` one
 * doesn't close when the pointer leaves. A pending open acts only under the decision and Trigger
 * element it started under, the corridor under its decision and both part elements, and a close
 * under its decision while that is still `hover`. Runs on browser events only; constructed in its
 * root's injection context.
 */
export class NavigationMenuIntent {
  readonly #context: NavigationMenuContext;
  readonly #errorHandler = inject(ErrorHandler);
  #pending: Pending | null = null;
  #closing: Closing | null = null;
  #corridor: Corridor | null = null;
  #handOver: HandOver | null = null;
  #position: Position | null = null;

  constructor(context: NavigationMenuContext) {
    this.#context = context;
  }

  /** A hovering pointer entered `item`'s Trigger. */
  triggerEnter(item: NavigationMenuItemContext, event: PointerEvent): void {
    this.track(event);

    const handOver = this.#handOver;

    if (handOver === null || !hovering(event)) {
      this.#enter(item, event);
      return;
    }

    if (item === handOver.decision.item) {
      // Back on the decision's own Trigger: the hold returns and nothing closes.
      this.#endHandOver();
      this.#enter(item, event);
      return;
    }

    this.#endHandOver();

    try {
      this.#enter(item, event);
    } finally {
      // Another Trigger's enter that didn't switch: the decision closes as the 0 leave decided.
      this.#guard(() => this.#closeNow(handOver.decision));
    }
  }

  /**
   * A hovering pointer's position: a Trigger's enter and, while an item is open, the document's
   * capture-phase `pointermove`. A corridor starts from the last one over its Trigger.
   */
  track(event: PointerEvent): void {
    if (hovering(event)) {
      this.#position = {
        pointer: identity(event),
        point: { x: event.clientX, y: event.clientY },
        target: event.target,
      };
    }
  }

  /** A becoming-disabled `item` loses its pending open, even if it's enabled again before expiry. */
  itemDisabled(item: NavigationMenuItemContext): void {
    if (this.#pending?.item === item) {
      this.#cancelPending();
    }
  }

  #enter(item: NavigationMenuItemContext, event: PointerEvent): void {
    const trigger = item.trigger;

    if (!hovering(event) || trigger === null || !this.#context.enabled(item)) {
      return;
    }

    let corridor = this.#corridor;

    // A corridor whose decision or parts are gone holds nothing: this Trigger acts at once.
    if (corridor !== null && !this.#corridorCurrent(corridor)) {
      this.#endCorridor();
      corridor = null;
    }

    // Another pointer can't take over a corridor.
    if (corridor !== null && !samePointer(event, corridor.pointer)) {
      return;
    }

    const decision = this.#context.decision();
    const current = decision.item;

    if (current === item) {
      this.#endCorridor();
      this.#cancelClose();
      return;
    }

    if (current !== undefined) {
      if (corridor !== null && corridor.decision === decision) {
        corridor.waiting = { item, trigger };
      } else {
        this.#switch(current, item);
      }

      return;
    }

    this.#scheduleOpen(decision, item, trigger);
  }

  /** A hovering pointer left `item`'s Trigger. */
  triggerLeave(item: NavigationMenuItemContext, event: PointerEvent): void {
    if (!hovering(event)) {
      return;
    }

    if (this.#pending?.item === item) {
      this.#cancelPending();
    }

    const corridor = this.#corridor;

    if (corridor !== null) {
      if (!samePointer(event, corridor.pointer)) {
        return;
      }

      if (corridor.waiting?.item === item) {
        corridor.waiting = null;
      }
    }

    const decision = this.#context.decision();

    if (decision.item !== item) {
      return;
    }

    const trigger = item.trigger;
    const panel = item.panel;

    // Toward a rendered Panel from inside the document: the corridor holds the panel, opened by
    // hover or not, against a switch on the way. Leaving the document, along the trigger row or
    // away from the Panel, or with no Panel to travel to, a hover-opened panel's close starts.
    const polygon =
      event.relatedTarget !== null &&
      trigger !== null &&
      panel !== null &&
      panel.getClientRects().length > 0
        ? this.#towardPanel(trigger, panel, event)
        : null;

    if (polygon !== null) {
      this.#armCorridor(decision, trigger!, panel!, polygon, event);
    } else if (contained(panel, event.relatedTarget)) {
      // Straight onto its own Panel, such as a link of a Panel with no box: not a leave.
    } else if (!this.#handOff(decision, item, event)) {
      this.#release(decision);
    }
  }

  /** A hovering pointer entered `item`'s Panel. */
  panelEnter(item: NavigationMenuItemContext, event: PointerEvent): void {
    const corridor = this.#corridor;

    if (!hovering(event) || (corridor !== null && !samePointer(event, corridor.pointer))) {
      return;
    }

    if (this.#context.current() === item) {
      this.#endCorridor();
      this.#cancelClose();

      if (this.#handOver?.decision.item === item) {
        this.#endHandOver();
      }
    }
  }

  /**
   * A hovering pointer left `item`'s Panel; moving onto its own Trigger keeps it, and moving
   * straight onto another enabled Trigger leaves the panel to that Trigger's warm switch.
   */
  panelLeave(item: NavigationMenuItemContext, event: PointerEvent): void {
    if (
      !hovering(event) ||
      this.#corridor !== null ||
      contained(item.trigger, event.relatedTarget)
    ) {
      return;
    }

    const decision = this.#context.decision();

    if (decision.item === item && !this.#handOff(decision, item, event)) {
      this.#release(decision);
    }
  }

  /**
   * A hover `decision`'s leave of `item`'s part with a 0 `closeDelay`, straight onto another
   * enabled Trigger, hands the decision to that Trigger's `pointerenter`, which switches in the
   * same move: releasing first would close the panel at once and turn the switch into a cold open.
   * Returns whether it did. A nonzero delay releases as usual; a switch ends that close.
   */
  #handOff(
    decision: NavigationMenuDecision,
    item: NavigationMenuItemContext,
    event: PointerEvent,
  ): boolean {
    const next = this.#context.triggerItem(event.relatedTarget);

    if (
      decision.kind !== "hover" ||
      next === undefined ||
      next === item ||
      this.#context.closeDelay() !== 0
    ) {
      return false;
    }

    this.#endHandOver();

    const timer = setTimeout(() => {
      if (this.#handOver?.timer !== timer) {
        return;
      }

      this.#handOver = null;
      this.#guard(() => this.#closeNow(decision));
    });

    this.#handOver = { decision, timer };
    return true;
  }

  #endHandOver(): void {
    if (this.#handOver !== null) {
      clearTimeout(this.#handOver.timer);
      this.#handOver = null;
    }
  }

  /** A handed-over `decision` still current and `hover` closes now: its leave read a 0 delay. */
  #closeNow(decision: NavigationMenuDecision): void {
    if (this.#context.fresh(decision) && decision.kind === "hover") {
      this.#context.write(null, "sticky");
    }
  }

  /** A `pointerdown` on `item`'s Trigger: its pending open gives way to the click. */
  triggerPress(item: NavigationMenuItemContext): void {
    if (this.#pending?.item === item) {
      this.#cancelPending();
    }
  }

  /** Every timer and the corridor end: a write, a promotion, a new decision or destruction. */
  clear(): void {
    this.#cancelPending();
    this.#cancelClose();
    this.#endCorridor();
    this.#endHandOver();
  }

  /**
   * Schedules a cold open under the closed `decision` and `trigger`. Both delays are validated
   * now; an invalid one throws here and nothing is scheduled. 0 opens in this event.
   */
  #scheduleOpen(
    decision: NavigationMenuDecision,
    item: NavigationMenuItemContext,
    trigger: HTMLElement,
  ): void {
    if (this.#pending?.trigger === trigger && this.#pending.decision === decision) {
      return;
    }

    this.#cancelPending();

    const delay = validDelay(this.#context.openDelay(), "openDelay");

    validDelay(this.#context.closeDelay(), "closeDelay");

    if (delay === 0) {
      this.#context.write(item, "hover");
      return;
    }

    const timer = setTimeout(() => {
      if (this.#pending?.timer !== timer) {
        return;
      }

      this.#pending = null;
      this.#guard(() => {
        if (
          this.#context.fresh(decision) &&
          this.#context.enabled(item) &&
          item.trigger === trigger
        ) {
          this.#context.write(item, "hover");
        }
      });
    }, delay);

    this.#pending = { decision, item, trigger, timer };
  }

  /** A warm switch from the open `current` to `next`, unless focus is inside the open panel. */
  #switch(current: NavigationMenuItemContext, next: NavigationMenuItemContext): boolean {
    const active = this.#context.host.ownerDocument.activeElement;

    if (!this.#context.enabled(next) || contained(current.panel, active)) {
      return false;
    }

    this.#context.write(next, "hover");
    return true;
  }

  /**
   * The last hold of a hover `decision` ended: it closes after `closeDelay`, at once for 0. An
   * invalid `closeDelay` throws here and the panel stays open until the next hold change.
   */
  #release(decision: NavigationMenuDecision): void {
    if (decision.kind !== "hover" || this.#closing?.decision === decision) {
      return;
    }

    this.#cancelClose();

    const delay = validDelay(this.#context.closeDelay(), "closeDelay");

    if (delay === 0) {
      this.#context.write(null, "sticky");
      return;
    }

    const timer = setTimeout(() => {
      if (this.#closing?.timer !== timer) {
        return;
      }

      this.#closing = null;
      this.#guard(() => {
        if (this.#context.fresh(decision) && decision.kind === "hover") {
          this.#context.write(null, "sticky");
        }
      });
    }, delay);

    this.#closing = { decision, timer };
  }

  /**
   * The corridor a leave of `trigger` travels, when it heads toward `panel`: from the pointer's last
   * position over the Trigger to the Panel, if the leave's own position lies inside it. A move
   * along the trigger row or away from the Panel arms none.
   */
  #towardPanel(
    trigger: HTMLElement,
    panel: HTMLElement,
    event: PointerEvent,
  ): readonly ɵGracePoint[] | null {
    const position = this.#position;

    if (
      position === null ||
      !samePointer(event, position.pointer) ||
      !contained(trigger, position.target)
    ) {
      return null;
    }

    const polygon = corridorArea(position.point, panel.getBoundingClientRect());

    return ɵinsideGraceArea({ x: event.clientX, y: event.clientY }, polygon) ? polygon : null;
  }

  #armCorridor(
    decision: NavigationMenuDecision,
    trigger: HTMLElement,
    panel: HTMLElement,
    polygon: readonly ɵGracePoint[],
    event: PointerEvent,
  ): void {
    this.#endCorridor();
    this.#cancelClose();
    this.#corridor = {
      decision,
      trigger,
      panel,
      pointer: identity(event),
      polygon,
      waiting: null,
    };

    const document = this.#context.host.ownerDocument;

    document.addEventListener("pointermove", this.#corridorMove, true);
    document.addEventListener("pointerout", this.#corridorOut, true);
  }

  /** Whether the corridor still belongs to the current decision and its registered parts. */
  #corridorCurrent(corridor: Corridor): boolean {
    const item = corridor.decision.item;

    return (
      item !== undefined &&
      this.#context.fresh(corridor.decision) &&
      item.trigger === corridor.trigger &&
      item.panel === corridor.panel
    );
  }

  /**
   * Capture phase, so a widget stopping the move can't hide it. The corridor's pointer moving
   * outside it ends it: a waiting Trigger still under the pointer switches, else the close starts.
   */
  readonly #corridorMove = (event: PointerEvent): void => {
    const corridor = this.#corridor;

    if (corridor === null || !samePointer(event, corridor.pointer)) {
      return;
    }

    if (!this.#corridorCurrent(corridor)) {
      this.#endCorridor();
      this.#guard(() => this.#releaseAway(corridor.decision, event.target));
      return;
    }

    if (ɵinsideGraceArea({ x: event.clientX, y: event.clientY }, corridor.polygon)) {
      return;
    }

    this.#endCorridor();
    this.#guard(() => {
      const current = corridor.decision.item!;
      const waiting = corridor.waiting;
      const switched =
        waiting !== null &&
        waiting.item.trigger === waiting.trigger &&
        contained(waiting.trigger, event.target) &&
        this.#switch(current, waiting.item);

      if (!switched) {
        this.#release(corridor.decision);
      }
    });
  };

  /** The corridor's pointer left the document: the corridor ends and the close starts. */
  readonly #corridorOut = (event: PointerEvent): void => {
    const corridor = this.#corridor;

    if (
      corridor === null ||
      event.relatedTarget !== null ||
      !samePointer(event, corridor.pointer)
    ) {
      return;
    }

    this.#endCorridor();
    this.#guard(() => this.#releaseAway(corridor.decision, null));
  };

  /**
   * A corridor ended without a switch, also one whose parts were replaced: its decision closes as
   * a leave would, while it's still current and the pointer isn't over one of its item's parts.
   */
  #releaseAway(decision: NavigationMenuDecision, target: EventTarget | null): void {
    const item = decision.item;

    if (
      item === undefined ||
      !this.#context.fresh(decision) ||
      contained(item.trigger, target) ||
      contained(item.panel, target)
    ) {
      return;
    }

    this.#release(decision);
  }

  #endCorridor(): void {
    if (this.#corridor === null) {
      return;
    }

    this.#corridor = null;

    const document = this.#context.host.ownerDocument;

    document.removeEventListener("pointermove", this.#corridorMove, true);
    document.removeEventListener("pointerout", this.#corridorOut, true);
  }

  #cancelPending(): void {
    if (this.#pending !== null) {
      clearTimeout(this.#pending.timer);
      this.#pending = null;
    }
  }

  #cancelClose(): void {
    if (this.#closing !== null) {
      clearTimeout(this.#closing.timer);
      this.#closing = null;
    }
  }

  /** Timer callbacks and native listeners report their errors through `ErrorHandler`. */
  #guard(run: () => void): void {
    try {
      run();
    } catch (error) {
      this.#errorHandler.handleError(error);
    }
  }
}
