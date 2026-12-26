import { DestroyRef, Service, computed, effect, inject, signal, untracked } from "@angular/core";
import type { ModelSignal, Signal, WritableSignal } from "@angular/core";
import { transformedValue } from "@angular/forms/signals";
import type { ValidationError } from "@angular/forms/signals";
import { OrigamiColor } from "./color";
import type { OrigamiColorFormat } from "./color";
import { parseColor } from "./color-parse";
import type { ColorOwner } from "./color-owner";
import { ColorFieldContext } from "./color-field-context";
import { ColorPickerContext } from "./color-picker-context";

/** The text a field shows: a fresh object per format, so a same-text reset still reaches the Input. */
export interface ColorDraftText {
  readonly text: string;
}

/** An Input attached to a draft: its field's format. */
export interface ColorDraftAttachment {
  readonly format: Signal<OrigamiColorFormat>;
}

const BARE_HEX = /^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;

/**
 * @internal An owner's colour text and parser: Signal Forms' `transformedValue` over the owner's
 * colour, writing through the owner's guarded `write`. Publishing text parses it: valid text
 * writes the colour once (bare hex digits read as hex; text without alpha keeps the current
 * alpha; a colour that renders the same as the current one writes nothing), empty text writes
 * null, and anything else keeps the colour and sets a `colorParse` parse error on the owner's
 * `[formField]`. A write from anywhere replaces the text and clears the error; so does
 * `refresh()`.
 *
 * One per owner: provided by `ogColorPicker`, and by a standalone `ogColorField` through a
 * factory that reuses an enclosing picker's. It is created the first time an Input attaches,
 * outside any reactive context, in the owner's node injector, so `transformedValue` finds the
 * `[formField]` on the owner's element. Not an application authoring API.
 */
@Service({ autoProvided: false })
export class ColorDraft {
  /** The owner whose colour the draft shows and writes. */
  readonly owner: ColorOwner =
    inject(ColorPickerContext, { self: true, optional: true })?.owner ??
    inject(ColorFieldContext, { self: true }).owner;

  readonly #destroyRef = inject(DestroyRef);
  readonly #attached = signal<ColorDraftAttachment | null>(null);
  /** The running publish's admission hook; set only while one runs. */
  #onAdmitted: (() => void) | null = null;
  #publishing = false;
  /** True while `refresh()` writes the text: the write parses to nothing. */
  #refreshing = false;
  /** The format the text was last formatted in; undefined until the text is first read. */
  #formatted: OrigamiColorFormat | undefined;

  /** The text record, the committed colour's in the attached format until a publish. */
  readonly text: Signal<ColorDraftText>;
  /** The published parse errors; the owner's `[formField]` reports the same ones. */
  readonly parseErrors: Signal<readonly ValidationError.WithoutFieldTree[]>;
  /** The attached Input's format, `hexa` while none is attached. */
  readonly format = computed(() => this.#attached()?.format() ?? "hexa");

  constructor() {
    const owner = this.owner;
    // Angular 22.3's `transformedValue` calls only the model's getter and `set`: the getter reads
    // the owner's colour and `set` is the owner's guarded write, with the running publish's hook.
    // The getter changes with every write, so a write that a handler undoes with the same object
    // in the same task still replaces the text and clears the parse error.
    const proxy = Object.assign(
      computed(() => owner.changes(), { equal: () => false }),
      {
        set: (next: OrigamiColor | null): void => {
          owner.write(next, this.#onAdmitted ?? undefined);
        },
        update: (update: (value: OrigamiColor | null) => OrigamiColor | null): void => {
          proxy.set(update(untracked(owner.color)));
        },
        asReadonly: () => owner.color,
      },
    ) as unknown as WritableSignal<OrigamiColor | null>;
    const draft = transformedValue(proxy as unknown as ModelSignal<OrigamiColor | null>, {
      parse: (raw: ColorDraftText) => this.#parse(raw.text),
      format: (value: OrigamiColor | null) => this.#text(value),
    });

    this.text = draft.asReadonly();
    this.parseErrors = draft.parseErrors;
    this.#write = (record) => {
      draft.set(record);
    };

    // A new format shows the colour again in it, clearing a parse error; nothing is written. It
    // compares with the format the text was formatted in, so a refresh that already happened, or
    // a first read in the new format, isn't repeated: a repeat would replace text typed before an
    // Input hydrated.
    effect(() => {
      this.format();
      untracked(() => this.reconcileFormat());
    });
  }

  readonly #write: (record: ColorDraftText) => void;

  /**
   * Attaches the Input that shows this draft; a second Input while one is attached throws.
   * `destroyRef` detaches it and refreshes the text, only while it is still the attached one.
   */
  attach(input: ColorDraftAttachment, destroyRef: DestroyRef): void {
    if (untracked(this.#attached) !== null) {
      throw new Error("A colour owner supports only one mounted ogColorFieldInput.");
    }

    destroyRef.onDestroy(() => {
      if (untracked(this.#attached) !== input) {
        return;
      }

      this.#attached.set(null);
      untracked(() => this.refresh());
    });

    this.#attached.set(input);

    if (this.#formatted !== undefined && this.#formatted !== untracked(input.format)) {
      untracked(() => this.refresh());
    }
  }

  /** Whether `input` is the attached Input. */
  isAttached(input: ColorDraftAttachment): boolean {
    return untracked(this.#attached) === input;
  }

  /**
   * Parses `raw` and writes it through the owner. After a successful parse the text shows the
   * stored colour in the format current when the write returns, also when it wrote nothing.
   * Not reentrant: a publish from a handler of a running one is dropped.
   * @param onAdmitted - Runs once if the owner admits the write, before its `valueChange` handlers.
   * @param by - The publishing Input, which must be attached.
   * @returns Whether it ran.
   */
  publish(raw: string, onAdmitted: () => void, by: ColorDraftAttachment): boolean {
    if (this.#publishing || !this.isAttached(by)) {
      return false;
    }

    this.#publishing = true;
    this.#onAdmitted = onAdmitted;

    try {
      this.#write({ text: raw });

      if (untracked(this.parseErrors).length === 0) {
        this.refresh();
      }

      return true;
    } finally {
      this.#onAdmitted = null;
      this.#publishing = false;
    }
  }

  /**
   * Refreshes the text when the format changed since it was formatted; a commit calls it before
   * reading the text, so a format written in the same task as a blur applies first. Writes
   * signals: call it untracked.
   */
  reconcileFormat(): void {
    if (this.#formatted !== undefined && this.#formatted !== untracked(this.format)) {
      this.refresh();
    }
  }

  /**
   * Shows the committed colour again in the current format: unpublished text is discarded and the
   * parse errors clear. Writes nothing to the colour. Writes signals: call it untracked.
   */
  refresh(): void {
    if (this.#destroyRef.destroyed) {
      return;
    }

    this.#refreshing = true;

    try {
      this.#write(this.#text(untracked(this.owner.color)));
    } finally {
      this.#refreshing = false;
    }
  }

  #text(value: OrigamiColor | null): ColorDraftText {
    this.#formatted = untracked(this.format);

    if (value === null) {
      return { text: "" };
    }

    return { text: value.toString(this.#formatted) };
  }

  #parse(raw: string): {
    readonly value?: OrigamiColor | null;
    readonly error?: ValidationError.WithoutFieldTree;
  } {
    // Writes no value and no error: `transformedValue` then clears the parse errors.
    if (this.#refreshing) {
      return {};
    }

    const current = untracked(this.owner.color);
    let text = raw.trim();

    if (text === "") {
      if (current === null) {
        return {};
      }

      return { value: null };
    }

    if (BARE_HEX.test(text)) {
      text = `#${text}`;
    }

    const parsed = parseColor(text);

    if (parsed === null) {
      return { error: { kind: "colorParse" } };
    }

    let next = OrigamiColor[parsed.space](...parsed.channels, parsed.alpha);

    if (current !== null && !parsed.hasAlpha) {
      next = next.with("alpha", current.get("alpha"));
    }

    if (next.equals(current)) {
      return {};
    }

    return { value: next };
  }
}
