import { DestroyRef, Directive, ElementRef, inject } from "@angular/core";
import {
  ɵOrigamiPopoverAnchorOwner,
  ɵOrigamiPopoverElementAnchor,
} from "@loozo/origami-ui/popover";
import { HoverCardContext } from "./hover-card";

/**
 * The link the card previews, usually an `<a href>`: the composed Popover's Anchor and the element
 * Escape returns focus to. It binds no attribute, so the link keeps its own `id`, name, role and
 * activation, and may be co-applied with a Field control. It has no inputs and no Options.
 *
 * Mouse or pen `pointerenter`, and a keyboard-modality `focus` (`:focus-visible`, not the focus a
 * press or the card's own restore causes), schedule opening after the root's `openDelay`; the open
 * happens only if one of them is still there then. `pointerdown` and `click`, including Enter on a
 * link, cancel a pending open and leave an open card open. Touch never opens it. Requires a
 * nearest Hover card root, which it anchors even with a Popover root between them; a second
 * mounted Trigger fails clearly when it registers.
 */
@Directive({
  selector: "[ogHoverCardTrigger]",
  hostDirectives: [ɵOrigamiPopoverElementAnchor],
  providers: [
    // The element Anchor joins this Trigger's own card, never a Popover root between them.
    {
      provide: ɵOrigamiPopoverAnchorOwner,
      useFactory: (): ɵOrigamiPopoverAnchorOwner => ({ host: inject(HoverCardContext).host }),
    },
  ],
  host: {
    "(pointerenter)": "pointerEnter($event)",
    "(pointerleave)": "pointerLeave($event)",
    "(pointerdown)": "activate()",
    "(mousedown)": "mouseDown()",
    "(click)": "clicked()",
    "(focus)": "focused()",
    "(blur)": "blurred($event)",
  },
})
export class OrigamiHoverCardTrigger {
  readonly #context = inject(HoverCardContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal Registers this Trigger once it is initialized; a second mounted Trigger fails clearly. */
  ngOnInit(): void {
    this.#context.registerTrigger(this.#element, this.#destroyRef);
  }

  /** @internal Mouse or pen hover is an opening source and a hold; touch is ignored. */
  protected pointerEnter(event: PointerEvent): void {
    this.#context.intent.triggerEnter(event);
  }

  /** @internal Ends the hover; arms the corridor toward shown Content for the card's own open. */
  protected pointerLeave(event: PointerEvent): void {
    this.#context.intent.triggerLeave(this.#element, event);
  }

  /** @internal A pointer press cancels a pending open. */
  protected activate(): void {
    this.#context.intent.triggerActivate();
  }

  /** @internal Any activation, including Enter on a link, cancels a pending open and ends a press's pointer focus. */
  protected clicked(): void {
    this.#context.intent.triggerClick();
  }

  /** @internal The focus this press causes, in the same task and before its `click`, isn't a keyboard source. */
  protected mouseDown(): void {
    this.#context.intent.triggerMouseDown();
  }

  /**
   * @internal Keyboard-modality focus is an opening source and a hold. A stale focus is ignored, and
   * a replayed one counts only if the Trigger is still focused and `:focus-visible`, and not while the
   * `mousedown` latch is set: any focus delivered after a `mousedown` on the Trigger and before the
   * latch clears (that first focus, a `click` or `blur`, or a reset scheduled for a later task) is
   * ignored, whatever caused it.
   */
  protected focused(): void {
    this.#context.intent.triggerFocus(this.#element);
  }

  /** @internal Ends the keyboard source, unless focus moves into Content or the blur is stale. */
  protected blurred(event: FocusEvent): void {
    this.#context.intent.triggerBlur(this.#element, event);
  }
}
