import { Directive, HostAttributeToken, computed, forwardRef, inject, input } from "@angular/core";
import type { AbstractType, Provider, Signal, Type, WritableSignal } from "@angular/core";
import { ɵOrigamiCalendarPicker } from "@loozo/origami-ui/calendar";
import {
  OrigamiPopoverContent,
  OrigamiPopoverContentOptions,
  OrigamiPopoverContentState,
} from "@loozo/origami-ui/popover";
import type { OrigamiPopoverAlign, OrigamiPopoverSide } from "@loozo/origami-ui/popover";
import { injectUniqueId } from "@loozo/origami-ui/utils";
import { DatePickerContext } from "./date-picker-context";

/** Whole Content configuration, the composed Popover Content's fields. */
export abstract class OrigamiDatePickerContentOptions {
  /** Effective reactive DOM ID. */
  abstract readonly id: Signal<string>;
  /** Logical main side against the Trigger, direct default `block-end`. */
  abstract readonly side: Signal<OrigamiPopoverSide>;
  /** Logical cross alignment, direct default `start`. */
  abstract readonly align: Signal<OrigamiPopoverAlign>;
  /** Main-side separation in CSS pixels, direct default 0. */
  abstract readonly gap: Signal<number>;

  /**
   * Replaces every Content Option with an existing compatible provider.
   * @param type - Supplier of a compatible concrete or abstract provider class.
   * @returns A local provider.
   */
  static provideExisting(
    type: () =>
      | Type<OrigamiDatePickerContentOptions>
      | AbstractType<OrigamiDatePickerContentOptions>,
  ): Provider {
    return { provide: OrigamiDatePickerContentOptions, useExisting: forwardRef(type) };
  }

  /**
   * Replaces every Content Option.
   * @param factory - Runs in injection context; supply `id`, `side`, `align` and `gap`.
   * @returns A local provider.
   */
  static provideFactory(factory: () => OrigamiDatePickerContentOptions): Provider {
    return { provide: OrigamiDatePickerContentOptions, useFactory: factory };
  }
}

/**
 * The popup of a date picker, holding the Calendar. It must be inside a picker root; without one,
 * or as its second mounted Content, it throws. It composes `ogPopoverContent`, so it is positioned
 * against the Trigger, shown in the browser's top layer and `inert` until it is shown and again
 * once it starts to close.
 *
 * Put the Calendar root of the picker inside it: `ogCalendar` for `ogDatePicker` and
 * `ogDateTimePicker`, `ogCalendarMultiple` for `ogDatePickerMultiple`, `ogCalendarRange` for
 * `ogDatePickerRange` and `ogMonthCalendar` for `ogMonthPicker`. A Calendar of another kind is
 * reported through Angular's `ErrorHandler` and isn't connected to the picker, and a second one of
 * the right kind throws. Anything else inside, such as a Done button, is yours.
 *
 * It is a non-modal `role="dialog"` with `tabindex="-1"`. Without a static `aria-label` or
 * `aria-labelledby` of its own, it is named by the Field's Labels when the Trigger is the Field's
 * control, or by the Trigger's static `aria-labelledby` when it isn't. Without those, the Trigger's
 * static `aria-label` names it, else the Trigger itself. A bound name on the Trigger isn't copied,
 * so then name Content yourself.
 *
 * `state.open()` stays true until its exit has ended: use it, rather than the root's, to render the
 * Calendar only while it is needed.
 *
 * It also sets `id`, `popover`, `data-side`, `--og-anchor-width`, `--og-available-height` and the
 * attributes of `ogPresence`. Set your own `display` under `:popover-open` only, and use `gap`
 * instead of margins.
 */
@Directive({
  selector: "[ogDatePickerContent]",
  exportAs: "ogDatePickerContent",
  hostDirectives: [OrigamiPopoverContent],
  providers: [
    OrigamiDatePickerContentOptions.provideExisting(() => OrigamiDatePickerContent),
    OrigamiPopoverContentOptions.provideFactory(() => inject(OrigamiDatePickerContentOptions)),
    {
      provide: ɵOrigamiCalendarPicker,
      useFactory: (): ɵOrigamiCalendarPicker<unknown> => {
        const context = inject(DatePickerContext);

        return {
          get mode() {
            return context.mode();
          },
          get value(): WritableSignal<unknown> {
            return context.value();
          },
          disabled: context.disabled,
          readonly: context.readonly,
          chosen: () => context.chosen(),
          register: (calendar, destroyRef) => context.registerCalendar(calendar, destroyRef),
        };
      },
    },
  ],
  host: {
    role: "dialog",
    tabindex: "-1",
    "[attr.aria-labelledby]": "labelledBy()",
    "[attr.aria-label]": "label()",
  },
})
export class OrigamiDatePickerContent implements OrigamiDatePickerContentOptions {
  /** Own ID input, default a generated opaque hosted identity. */
  readonly id = input(injectUniqueId("date-picker-content"));
  /** Own logical side input, default `block-end`. */
  readonly side = input<OrigamiPopoverSide>("block-end");
  /** Own logical cross alignment input, default `start`. */
  readonly align = input<OrigamiPopoverAlign>("start");
  /** Own main separation input in CSS pixels, default 0. */
  readonly gap = input(0);
  /** Readonly Presence retention of the composed Popover Content, for gating children through an exit. */
  readonly state = inject(OrigamiPopoverContentState);

  readonly #context = inject(DatePickerContext);
  /**
   * Content's template `aria-labelledby`. The template, not the element: under hydration the
   * element holds the server's bound value.
   */
  readonly #staticLabelledBy = inject(new HostAttributeToken("aria-labelledby"), {
    optional: true,
  });
  /** Content's template `aria-label`, read like its `aria-labelledby`. */
  readonly #staticLabel = inject(new HostAttributeToken("aria-label"), { optional: true });

  /**
   * @internal Content's own static `aria-labelledby`; without a static name, the Trigger's
   * Labels, else the Trigger itself unless its static `aria-label` names Content.
   */
  protected readonly labelledBy = computed(() => {
    if (this.#staticLabelledBy !== null || this.#staticLabel !== null) {
      return this.#staticLabelledBy;
    }

    const labels = this.#context.labelledBy();

    if (labels !== null) {
      return labels;
    }

    if (this.#context.triggerLabel() !== null) {
      return null;
    }

    return this.#context.triggerId();
  });
  /**
   * @internal Content's own static `aria-label`, else the Trigger's static one while nothing
   * names Content by `aria-labelledby`.
   */
  protected readonly label = computed(() => {
    if (this.#staticLabel !== null) {
      return this.#staticLabel;
    }

    if (this.labelledBy() !== null) {
      return null;
    }

    return this.#context.triggerLabel();
  });
}
