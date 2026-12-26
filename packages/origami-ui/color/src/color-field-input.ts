import {
  APP_ID,
  DestroyRef,
  Directive,
  ElementRef,
  PLATFORM_ID,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  ɵEVENT_REPLAY_QUEUE as EVENT_REPLAY_QUEUE,
} from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import {
  EventInfoWrapper,
  EventPhase,
  getAppScopedQueuedEventInfos,
} from "@angular/core/primitives/event-dispatch";
import { ɵOrigamiFieldMembership } from "@loozo/origami-ui/field";
import { injectDeferred, injectUniqueId, ɵOrigamiDescribedBy } from "@loozo/origami-ui/utils";
import { ColorDraft } from "./color-draft";
import type { ColorDraftAttachment, ColorDraftText } from "./color-draft";
import { ColorFieldContext } from "./color-field-context";
import { OrigamiColorFieldInputOptions } from "./color-field-input-options";

/** A blur or Enter asking to commit the Input's text, live or replayed from before hydration. */
interface CommitRequest {
  readonly kind: "blur" | "enter";
  readonly origin: "live" | "replayed";
}

/**
 * Whether Angular replays the event from before hydration: from the early event contract
 * (`EventPhase.REPLAY`) or from a deferred block's queue (`Event.NONE`).
 */
function replayed(event: Event): boolean {
  return event.eventPhase === EventPhase.REPLAY || event.eventPhase === Event.NONE;
}

/** What the events Angular holds for replay on an Input say, read as it attaches. */
interface ReplayReading {
  /** Its last queued `compositionstart` has no `compositionend` after it. */
  readonly composing: boolean;
  /** The queued blurs and keys that more typing follows: each would commit text typed after it. */
  readonly superseded: ReadonlySet<Event>;
}

/**
 * Reads the events Angular holds for replay that target `element`, in order: whether they leave a
 * composition open (Number field Input's scan), and which blurs and keys an `input` or
 * `compositionstart` follows. The DOM holds only the last text, so a departure that more typing
 * follows can't commit the text it left.
 */
function readReplay(
  element: HTMLInputElement,
  appId: string,
  blockQueue: readonly { readonly event: Event }[],
): ReplayReading {
  let composing = false;
  const superseded = new Set<Event>();
  let departures: Event[] = [];

  for (const event of [
    ...getAppScopedQueuedEventInfos(appId).map((info) => new EventInfoWrapper(info).getEvent()),
    ...blockQueue.map((queued) => queued.event),
  ]) {
    if (event.target !== element) {
      continue;
    }

    if (event.type === "compositionstart") {
      composing = true;
    } else if (event.type === "compositionend") {
      composing = false;
    }

    if (event.type === "blur" || event.type === "keydown") {
      departures.push(event);
    } else if (event.type === "input" || event.type === "compositionstart") {
      for (const departure of departures) {
        superseded.add(departure);
      }

      departures = [];
    }
  }

  return { composing, superseded };
}

/**
 * The text input of an `ogColorField`, on a native `<input>`. It must be inside one, and it shows
 * the colour in the field's `format`.
 *
 * A blur or Enter commits the text if the user changed it. Enter also keeps the browser's default,
 * such as submitting a form, which happens after the commit. While an input method composes, Enter
 * commits nothing and a blur waits for the composition to end. A colour written meanwhile replaces
 * the text then, and the blur commits nothing.
 *
 * Outside a picker, it is the control of the `ogField` around it: a `<label ogFieldLabel>` names
 * it, and the Field sets `aria-describedby`, `aria-invalid` and `aria-required`. Don't add
 * `ogFieldControl`. Inside a picker the picker is the Field's control, so name the Input with
 * `aria-label`. Inside a picker, or without a Field, it has `aria-invalid="true"` while it keeps
 * text that isn't a colour; inside a picker also while the picker's Field shows errors.
 *
 * It sets `type="text"`, `id`, `value`, native `disabled` and `readonly`, `autocomplete="off"`,
 * `autocorrect="off"` and `spellcheck="false"`.
 *
 * Text typed before the page hydrates is kept and commits like any other, unless the colour's text
 * changed in the meantime. It has no `state`: read the root's.
 *
 * @example
 * ```html
 * <div ogColorField [(value)]="accent">
 *   <input ogColorFieldInput aria-label="Accent" />
 * </div>
 * ```
 */
@Directive({
  selector: "input[ogColorFieldInput]",
  hostDirectives: [ɵOrigamiDescribedBy],
  providers: [OrigamiColorFieldInputOptions.provideExisting(() => OrigamiColorFieldInput)],
  host: {
    type: "text",
    autocomplete: "off",
    autocorrect: "off",
    spellcheck: "false",
    "[attr.id]": "ownId()",
    "[attr.value]": "text()",
    "[disabled]": "disabledProperty()",
    "[attr.readonly]": "readonlyAttribute()",
    "[attr.aria-invalid]": "invalid()",
    "[attr.aria-required]": "required()",
    "(input)": "edited($event)",
    "(compositionstart)": "compositionStart($event)",
    "(compositionend)": "compositionEnd($event)",
    "(keydown)": "keydown($event)",
    "(blur)": "blurred($event)",
  },
})
export class OrigamiColorFieldInput implements OrigamiColorFieldInputOptions {
  /** Own DOM ID, default a generated one kept through hydration. Replaced Options supply it instead. */
  readonly id = input(injectUniqueId("color-field-input"));

  readonly #options = injectDeferred(OrigamiColorFieldInputOptions);
  readonly #context = inject(ColorFieldContext);
  readonly #resolveDraft = injectDeferred(ColorDraft);
  readonly #element = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  readonly #appId = inject(APP_ID);
  readonly #blockQueue = inject(EVENT_REPLAY_QUEUE);
  readonly #browser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly #membership = new ɵOrigamiFieldMembership(() => this.#options().id(), {
    labelable: true,
    formState: () => this.#context.formState(),
  });
  /** This Input's attachment to the draft: its field's format. */
  readonly #attachment: ColorDraftAttachment = { format: this.#context.format };
  /**
   * The server's `value` attribute, read before any host binding writes it; null for an Input
   * that doesn't hydrate.
   */
  readonly #serverText: string | null = null;
  /** The owner's draft, from `ngOnInit`; null before and on a destroyed view. */
  #draft: ColorDraft | null = null;
  /** The draft record the Input last put in the DOM; set at attach, then only by `#show`. */
  #shown: ColorDraftText | undefined;
  /**
   * A composition is open: from a genuine `compositionstart`, or at attach when the events
   * Angular holds for replay leave one open, until a genuine `compositionend`.
   */
  readonly #composing = signal(false);
  /** A blur that arrived while composing, committed once the composition ends. */
  #pendingDeparture: CommitRequest | undefined;
  /** A live `input` or `compositionstart` reached the Input since it attached. */
  #editedSinceAttach = false;
  /** Replayed blurs and keys that typing queued after them supersedes; they commit nothing. */
  #superseded: ReadonlySet<Event> = new Set();

  /** @internal The effective DOM ID. */
  protected readonly ownId = computed(() => this.#options().id());
  /**
   * @internal The `value` attribute: the text, held while composing, since a changed attribute
   * also replaces an untouched Input's live text; the server's while a composition open at
   * attach holds it.
   */
  protected readonly text = linkedSignal<{ text: string; composing: boolean }, string>({
    source: () => ({ text: this.#context.text(), composing: this.#composing() }),
    computation: (source, previous) => {
      if (source.composing) {
        return previous?.value ?? this.#serverText ?? source.text;
      }

      return source.text;
    },
  });
  /** @internal */
  protected readonly disabledProperty = this.#context.disabled;
  /** @internal */
  protected readonly readonlyAttribute = computed(() => {
    if (this.#context.readonly()) {
      return "";
    }

    return null;
  });
  /**
   * @internal A standalone Input managed by its Field follows the Field's shown errors; inside a
   * picker, a kept parse error or the picker's Field's shown errors; otherwise a kept parse error,
   * else the static attribute, which the unmanaged membership returns.
   */
  protected readonly invalid = computed(() => {
    if (this.#context.picker === null && this.#membership.managed()) {
      return this.#membership.invalid();
    }

    if (this.#context.invalid()) {
      return "true";
    }

    const pickerInvalid = this.#context.picker?.sliderPart.invalid() ?? null;

    if (pickerInvalid === null) {
      return this.#membership.invalid();
    }

    if (pickerInvalid) {
      return "true";
    }

    return null;
  });
  /** @internal `"true"` while the bound field is required. */
  protected readonly required = this.#membership.required;

  constructor() {
    if (this.#browser) {
      this.#serverText = this.#element.getAttribute("value");
    }

    // The first render shows the client draft when it differs from what the Input shows: a
    // colour that changed before a server-rendered Input attached replaces the text typed against
    // the old one, after a composition open then ends.
    afterNextRender(() => {
      if (this.#attached() && !this.#composing()) {
        this.#showSupersedingRecord();
      }
    });

    // A write from anywhere replaces the text; while composing, the composition's end does.
    afterRenderEffect({
      write: () => {
        // The record, not its text: a reset to the same value is a new record with the same text.
        const record = this.#draft?.text();

        untracked(() => {
          if (record !== undefined && this.#attached() && this.#shown !== undefined) {
            if (!this.#composing() && record !== this.#shown) {
              this.#show(record);
            }
          }
        });
      },
    });
  }

  /**
   * @internal Attaches to the owner's draft and registers with the field and, standalone, the
   * nearest Field, once inputs are set; decides what the Input shows.
   */
  ngOnInit(): void {
    if (this.#destroyRef.destroyed) {
      return;
    }

    const draft = untracked(() => this.#resolveDraft());
    const detach = untracked(() => draft.attach(this.#attachment));

    this.#draft = draft;

    this.#destroyRef.onDestroy(detach);
    this.#context.registerInput(this.#element, draft, this.#destroyRef);

    if (this.#context.picker === null) {
      this.#membership.register(this.#destroyRef);
    }

    if (!this.#browser) {
      return;
    }

    const record = untracked(draft.text);

    if (this.#serverText === null) {
      this.#show(record);

      return;
    }

    const replay = readReplay(this.#element, this.#appId, this.#blockQueue);

    this.#composing.set(replay.composing);
    this.#superseded = replay.superseded;

    // The colour is unchanged since the server rendered: text typed before hydration stays, a
    // pending edit for the first commit.
    if (this.#serverText === record.text) {
      this.#shown = record;
    }
  }

  /** @internal Enter commits, not while composing nor once prevented; its default stays. */
  protected keydown(event: KeyboardEvent): void {
    const isEnter = event.key === "Enter" && !event.isComposing && event.keyCode !== 229;

    if (isEnter && !event.defaultPrevented && !this.#superseded.has(event)) {
      this.#commit({ kind: "enter", origin: replayed(event) ? "replayed" : "live" });
    }
  }

  /** @internal Leaving the Input commits. */
  protected blurred(event: FocusEvent): void {
    if (!this.#superseded.has(event)) {
      this.#commit({ kind: "blur", origin: replayed(event) ? "replayed" : "live" });
    }
  }

  /** @internal A live edit since attach drops outstanding replayed commits. */
  protected edited(event: Event): void {
    if (this.#attached() && !replayed(event)) {
      this.#editedSinceAttach = true;
    }
  }

  /** @internal A genuine composition start; a replayed one is older than any genuine one. */
  protected compositionStart(event: CompositionEvent): void {
    if (this.#attached() && !replayed(event)) {
      this.#composing.set(true);
      this.#editedSinceAttach = true;
    }
  }

  /**
   * @internal A genuine composition end: a write that arrived during it replaces the text and
   * drops a blur held during it; otherwise that blur commits now.
   */
  protected compositionEnd(event: CompositionEvent): void {
    if (!this.#attached() || replayed(event)) {
      return;
    }

    this.#composing.set(false);

    const departure = this.#pendingDeparture;

    this.#pendingDeparture = undefined;

    if (this.#showSupersedingRecord()) {
      return;
    }

    if (departure !== undefined) {
      this.#commit(departure);
    }
  }

  #attached(): boolean {
    return (
      !this.#destroyRef.destroyed &&
      this.#draft !== null &&
      this.#draft.isAttached(this.#attachment)
    );
  }

  /**
   * Publishes the text once, if the user edited it since the Input last showed the draft. The
   * owner's admission is this commit's alone, so a handler's nested commit doesn't add one.
   */
  #commit(request: CommitRequest): void {
    if (!this.#attached() || !this.#context.alive) {
      return;
    }

    if (request.origin === "replayed" && this.#editedSinceAttach) {
      return;
    }

    if (this.#context.disabled() || this.#context.readonly()) {
      return;
    }

    if (this.#composing()) {
      if (request.kind === "blur") {
        this.#pendingDeparture = request;
      }

      return;
    }

    const draft = this.#draft;

    // A format written since the last render shows the colour in it first, discarding the text.
    draft?.reconcileFormat();

    // A write replaced the draft since the Input showed it: the text it supersedes isn't edited.
    if (this.#showSupersedingRecord()) {
      return;
    }

    const raw = this.#element.value;

    if (draft === null || this.#shown === undefined || raw === this.#shown.text) {
      return;
    }

    let admitted = false;
    const published = draft.publish(
      raw,
      () => {
        admitted = true;
      },
      this.#attachment,
    );

    if (!published) {
      return;
    }

    if (this.#attached()) {
      this.#show(draft.text());
    }

    if (admitted) {
      this.#context.commit();
    }
  }

  /** Shows the draft record if it isn't the one shown. @returns Whether it did. */
  #showSupersedingRecord(): boolean {
    const record = this.#draft?.text();

    if (record === undefined || record === this.#shown) {
      return false;
    }

    this.#show(record);

    return true;
  }

  /** Puts a record in the DOM, writing the text only when it differs, so the caret stays. */
  #show(record: ColorDraftText): void {
    if (this.#element.value !== record.text) {
      this.#element.value = record.text;
    }

    this.#shown = record;
  }
}
