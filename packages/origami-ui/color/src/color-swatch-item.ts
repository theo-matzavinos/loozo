import {
  DestroyRef,
  Directive,
  ElementRef,
  booleanAttribute,
  computed,
  inject,
  input,
} from "@angular/core";
import {
  OrigamiRadioGroupItemOptions,
  ɵOrigamiRadioGroupItemRoot,
} from "@loozo/origami-ui/radio-group";
import { injectDeferred, injectUniqueValue } from "@loozo/origami-ui/utils";
import type { OrigamiColor } from "./color";
import { ColorSwatchGroupContext } from "./color-swatch-group-context";
import { OrigamiColorSwatchItemOptions } from "./color-swatch-item-options";
import { colorInput } from "./color-transform";

/**
 * A preset colour in an `ogColorSwatchGroup`: a native `type="button"` with `role="radio"` and
 * always-present `aria-checked`, checked while its group picks it as the swatch matching the
 * group's colour (see `ogColorSwatchGroup`). Click, Enter or Space focuses it and, if it isn't
 * the checked swatch, writes its colour once through the group, unless that colour is the
 * identical stored state of the value, which only moves the check. Arrow keys, Home and End
 * move as in a Radio Group and check the swatch they focus; one swatch is the tab stop. Its own or
 * the group's disabled policy makes the composed `ogButton` set native `disabled`,
 * `aria-disabled` and `data-disabled` and removes it from navigation.
 * Binds `data-checked` while checked and `--og-color`, its colour as `rgb()` text, for the
 * consumer's CSS. The consumer names it, such as with `aria-label`. Requires a nearest
 * `ogColorSwatchGroup`.
 *
 * Moving mounted swatches without re-creating them keeps the earlier DOM order for the first
 * matching swatch until a swatch registers, unregisters or the colour changes.
 */
@Directive({
  selector: "button[ogColorSwatchItem]",
  hostDirectives: [ɵOrigamiRadioGroupItemRoot],
  providers: [
    OrigamiColorSwatchItemOptions.provideExisting(() => OrigamiColorSwatchItem),
    OrigamiRadioGroupItemOptions.provideFactory(() => {
      const options = injectDeferred(OrigamiColorSwatchItemOptions);
      const value = injectUniqueValue("color-swatch");

      return {
        value: computed(() => value),
        disabled: computed(() => options().disabled()),
        focusableWhenDisabled: computed(() => false),
      };
    }),
  ],
  host: {
    "[style.--og-color]": "colorProperty()",
  },
})
export class OrigamiColorSwatchItem implements OrigamiColorSwatchItemOptions {
  /**
   * Own colour, required: an `OrigamiColor`, or text `OrigamiColor.parse` accepts, such as
   * `"#e11d48"`; other text throws a `TypeError` when bound. Replaced Options supply the effective
   * colour instead.
   */
  readonly color = input.required<OrigamiColor, OrigamiColor | string>({
    transform: (value: OrigamiColor | string) => colorInput("ogColorSwatchItem", value),
  });
  /** Own disabled input, default false with boolean-attribute coercion; combined with the group's. */
  readonly disabled = input(false, { transform: booleanAttribute });

  readonly #options = injectDeferred(OrigamiColorSwatchItemOptions);
  readonly #item = injectDeferred(OrigamiRadioGroupItemOptions);
  readonly #context = inject(ColorSwatchGroupContext);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);

  /** @internal The colour as `rgb()` text. */
  protected readonly colorProperty = computed(() => this.#options().color().toString("rgb"));

  /** @internal Registers with the group once inputs are set. */
  ngOnInit(): void {
    const options = this.#options();

    this.#context.registerSwatch(
      {
        id: this.#item().value(),
        element: this.#element,
        color: computed(() => options.color()),
      },
      this.#destroyRef,
    );
  }
}
