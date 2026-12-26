import {
  DestroyRef,
  Directive,
  ElementRef,
  ErrorHandler,
  computed,
  forwardRef,
  inject,
  input,
} from "@angular/core";
import type { AbstractType, Provider, Signal, Type } from "@angular/core";
import { injectDeferred, ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { CalendarContext } from "./calendar-context";
import { levelOf } from "./calendar-grid-model";

/**
 * Effective cell configuration. Other parts read it only once the cell has registered in
 * `ngOnInit`, after Angular set its inputs, so replacement Options may use required inputs.
 */
export abstract class OrigamiCalendarCellOptions {
  /**
   * The cell's date at the level of the root's current view: a day `YYYY-MM-DD` (days), a month
   * `YYYY-MM` (months) or a year `YYYY` (years), usually the `date` of a `state.weeks()`,
   * `state.months()` or `state.years()` record. Required: there is no default. A value that isn't
   * a canonical date of the current view's level is reported through Angular's `ErrorHandler`
   * when the cell registers, and the cell is inert while its level isn't the view's.
   */
  abstract readonly date: Signal<string>;

  /**
   * Replaces cell Options with an existing compatible concrete or abstract provider.
   * @param type - Supplier of a compatible concrete or abstract provider class, allowing forward
   *   references and host-directive composition.
   * @returns A local provider.
   */
  static provideExisting(
    type: () => Type<OrigamiCalendarCellOptions> | AbstractType<OrigamiCalendarCellOptions>,
  ): Provider {
    return { provide: OrigamiCalendarCellOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces all cell Options with a structurally compatible result.
   * @param factory - Executes in Angular injection context; supply `date`.
   * @returns A local provider; unused directive defaults are not merged into the result.
   */
  static provideFactory(factory: () => OrigamiCalendarCellOptions): Provider {
    return { provide: OrigamiCalendarCellOptions, useFactory: factory };
  }
}

/** The date shape each view's cells take. */
const patterns = { days: "YYYY-MM-DD", months: "YYYY-MM", years: "YYYY" } as const;

function marker(value: boolean): "" | null {
  if (value) {
    return "";
  }

  return null;
}

/**
 * A day, month or year of a Calendar's grid, usually a `<td>`. It must be inside a Calendar root,
 * and its `date` must match the root's view: `YYYY-MM-DD` in the days view, `YYYY-MM` in the months
 * view, `YYYY` in the years view. To leave another month's days blank, keep their `<td>` without
 * this directive.
 *
 * Its `aria-label` is the full localized date, such as "Tuesday, October 27, 2026", and replaces
 * its content as its name. A click, Enter or Space chooses it, or, for a month or year that isn't
 * itself a value, shows the days or months in it. A disabled cell takes focus but can't be chosen,
 * and none takes focus while the root is disabled.
 *
 * It sets `role="gridcell"`, which a `role` in your template replaces, `tabindex`,
 * `aria-current="date"` on today and `aria-disabled` while it is disabled. In the view where the
 * value itself is chosen, a selected cell has `aria-selected="true"`; the others have `"false"`
 * where several days can be selected. A selected cell's `aria-describedby` points to the root's
 * `selectedDescription`, if you gave one.
 *
 * Style it with `data-selected` (selected, or the month or year holding the value), `data-today`,
 * `data-disabled`, `data-current` (the displayed month or year) and `data-outside` (a day of a
 * neighbouring month). Under `ogCalendarRange` there are also `data-range-start`, `data-range-end`,
 * `data-in-range` and, for the days the next choice would span, `data-preview`.
 */
@Directive({
  selector: "[ogCalendarCell]",
  hostDirectives: [ɵOrigamiDescribedBy],
  providers: [OrigamiCalendarCellOptions.provideExisting(() => OrigamiCalendarCell)],
  host: {
    role: "gridcell",
    "[attr.tabindex]": "tabIndex()",
    "[attr.aria-label]": "ariaLabel()",
    "[attr.aria-selected]": "ariaSelected()",
    "[attr.aria-current]": "ariaCurrent()",
    "[attr.aria-disabled]": "ariaDisabled()",
    "[attr.data-selected]": "selected()",
    "[attr.data-today]": "today()",
    "[attr.data-current]": "current()",
    "[attr.data-outside]": "outside()",
    "[attr.data-disabled]": "disabledAttribute()",
    "[attr.data-range-start]": "rangeStart()",
    "[attr.data-range-end]": "rangeEnd()",
    "[attr.data-in-range]": "inRange()",
    "[attr.data-preview]": "preview()",
    "(keydown)": "keydown($event)",
    "(click)": "clicked()",
    "(focus)": "focused()",
  },
})
export class OrigamiCalendarCell implements OrigamiCalendarCellOptions {
  /**
   * Own required date input, `YYYY-MM-DD`, `YYYY-MM` or `YYYY` by the root's view; replaced
   * Options supply the effective date instead.
   */
  readonly date = input.required<string>();

  readonly #options = injectDeferred(OrigamiCalendarCellOptions);
  readonly #context = inject(CalendarContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  readonly #errorHandler = inject(ErrorHandler);
  readonly #describedBy = inject(ɵOrigamiDescribedBy);
  /** The effective date while it is canonical at the current view's level; an inert cell's is null. */
  readonly #date = computed(() => {
    const date = this.#options().date();

    if (levelOf(date) !== this.#context.view()) {
      return null;
    }

    return date;
  });
  readonly #disabled = computed(() => {
    const date = this.#date();

    return date === null || this.#context.disabled() || this.#context.isCellDisabled(date);
  });

  /** @internal "0" on the tab stop, "-1" elsewhere, none while disabled or inert. */
  protected readonly tabIndex = computed(() => {
    const date = this.#date();

    if (date === null || this.#context.disabled()) {
      return null;
    }

    if (this.#context.tabStop() === date) {
      return "0";
    }

    return "-1";
  });
  /** @internal The full localized date, month or year. */
  protected readonly ariaLabel = computed(() => {
    const date = this.#date();

    if (date === null) {
      return null;
    }

    return this.#context.label(date);
  });
  readonly #selected = computed(() => {
    const date = this.#date();

    return date !== null && this.#context.isSelected(date);
  });
  /**
   * @internal In the value's own view, "true" on a selected cell and "false" on the others where
   * several days can be selected; else absent.
   */
  protected readonly ariaSelected = computed(() => {
    if (this.#date() === null || !this.#context.valueView()) {
      return null;
    }

    if (this.#selected()) {
      return "true";
    }

    if (this.#context.multiselectable()) {
      return "false";
    }

    return null;
  });
  /** @internal Selected marker. */
  protected readonly selected = computed(() => marker(this.#selected()));
  /** The selected-description node's ID while the cell is `aria-selected="true"`, else none. */
  readonly #selectionDescribedBy = computed<readonly string[]>(() => {
    if (this.ariaSelected() !== "true") {
      return [];
    }

    const id = this.#context.selectionDescribedBy();

    if (id === null) {
      return [];
    }

    return [id];
  });
  readonly #today = computed(() => {
    const date = this.#date();

    return date !== null && this.#context.isToday(date);
  });
  /** @internal `aria-current="date"` on today, today's month or today's year. */
  protected readonly ariaCurrent = computed(() => {
    if (this.#today()) {
      return "date";
    }

    return null;
  });
  /** @internal Today marker. */
  protected readonly today = computed(() => marker(this.#today()));
  /** @internal The displayed month or year in a coarser view. */
  protected readonly current = computed(() => {
    const date = this.#date();

    return marker(date !== null && this.#context.isCurrent(date));
  });
  /** @internal Outside-month marker. */
  protected readonly outside = computed(() => {
    const date = this.#date();

    return marker(date !== null && this.#context.isOutside(date));
  });
  /** @internal Disabled ARIA. */
  protected readonly ariaDisabled = computed(() => {
    if (this.#disabled()) {
      return "true";
    }

    return null;
  });
  /** @internal Disabled marker. */
  protected readonly disabledAttribute = computed(() => marker(this.#disabled()));
  /** @internal The committed range's first day. */
  protected readonly rangeStart = computed(() => {
    const date = this.#date();

    return marker(date !== null && this.#context.isRangeStart(date));
  });
  /** @internal The committed range's last day. */
  protected readonly rangeEnd = computed(() => {
    const date = this.#date();

    return marker(date !== null && this.#context.isRangeEnd(date));
  });
  /** @internal A day of the committed range, its ends included. */
  protected readonly inRange = computed(() => {
    const date = this.#date();

    return marker(date !== null && this.#context.isInRange(date));
  });
  /** @internal A day the pending range would span. */
  protected readonly preview = computed(() => {
    const date = this.#date();

    return marker(date !== null && this.#context.isPreviewed(date));
  });

  constructor() {
    // Native listeners, not host listeners: the pointer crosses cells constantly, and only a
    // pending range reads what it hovers, so a crossing needn't schedule change detection.
    const entered = (): void => {
      const date = this.#date();

      if (date !== null) {
        this.#context.pointerEntered(date);
      }
    };
    const left = (): void => {
      const date = this.#date();

      if (date !== null) {
        this.#context.pointerLeft(date);
      }
    };

    this.#element.addEventListener("pointerenter", entered);
    this.#element.addEventListener("pointerleave", left);
    this.#destroyRef.onDestroy(() => {
      this.#element.removeEventListener("pointerenter", entered);
      this.#element.removeEventListener("pointerleave", left);
    });
  }

  /**
   * @internal Registers with the Calendar once Angular has set its inputs, reporting a date that
   * isn't a canonical date of the current view's level, and its selected description with the
   * shared description.
   */
  ngOnInit(): void {
    const date = this.#options().date();
    const view = this.#context.view();

    if (levelOf(date) !== view) {
      this.#errorHandler.handleError(
        new Error(
          `ogCalendarCell: the ${view} view requires a ${patterns[view]} date from 0001 to 9999; got ${JSON.stringify(date)}. The cell is inert.`,
        ),
      );
    }

    this.#context.registerCell({ element: this.#element, date: this.#date }, this.#destroyRef);
    this.#describedBy.register(this.#selectionDescribedBy, this.#destroyRef);
  }

  /** @internal The Calendar's keys. */
  protected keydown(event: KeyboardEvent): void {
    const date = this.#date();

    if (date !== null) {
      this.#context.keydown(date, this.#element, event);
    }
  }

  /** @internal A click focuses the cell, as not every engine does for a table cell, then chooses it. */
  protected clicked(): void {
    const date = this.#date();

    if (date === null || this.#context.disabled()) {
      return;
    }

    if (this.#element.ownerDocument.activeElement !== this.#element) {
      this.#element.focus();
    }

    this.#context.choose(date);
  }

  /** @internal The focused day is the tab stop. */
  protected focused(): void {
    const date = this.#date();

    if (date !== null) {
      this.#context.focused(date);
    }
  }
}
