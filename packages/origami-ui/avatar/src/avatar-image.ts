import {
  DestroyRef,
  Directive,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
} from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { AvatarContext } from "./avatar-context";
import type { AvatarImageRegistration } from "./avatar-context";
import { OrigamiAvatarImageOptions } from "./avatar-image-options";

/**
 * The image of an `ogAvatar`, on a native `<img>`. It must be inside one; without one, or as its
 * second mounted Image, it throws. Bind the address to `src`: null, undefined and `""` mean there
 * is no image. You write `alt`, `srcset`, `loading` and the other native attributes. It can't be
 * combined with `ngSrc`.
 *
 * The server renders its `src`, so the browser can show it before hydration. While it loads it
 * stays visible, over the Fallback if you stack them. It is hidden while there is no image or it
 * failed, and the Fallback is hidden once it has loaded.
 *
 * A new `src` keeps the previous picture until the new one is ready. If one person's photo must
 * never stand in for another's, let null render in between or create a new element. Setting the
 * same `src` again doesn't retry a failed image; letting null render in between does. Changing only
 * `srcset` or `sizes` doesn't set the status back to loading, but the browser's next load or error
 * updates it.
 *
 * It sets `src`, `hidden` and `aria-hidden`, so don't write the last two yourself. The image is
 * hidden from screen readers until it has loaded, and the Fallback from then on.
 *
 * It has no `state`: read the root's. An SVG without its own width can be reported as failed in
 * some browsers.
 *
 * @example
 * ```html
 * <span ogAvatar class="avatar">
 *   <span ogAvatarFallback>Theo Matzavinos</span>
 *   <img ogAvatarImage [src]="photoUrl()" alt="Theo Matzavinos" />
 * </span>
 * ```
 */
@Directive({
  selector: "img[ogAvatarImage]",
  providers: [OrigamiAvatarImageOptions.provideExisting(() => OrigamiAvatarImage)],
  host: {
    "[attr.src]": "source()",
    "[attr.hidden]": "hiddenAttribute()",
    "[attr.aria-hidden]": "ariaHidden()",
  },
})
export class OrigamiAvatarImage implements OrigamiAvatarImageOptions {
  /**
   * Own source input, default null: a URL or data URI, or null, undefined or `""` for none, which
   * all normalize to null. Replaced Options supply the effective source instead.
   */
  readonly src = input<string | null, string | null | undefined>(null, {
    transform: (value) => value || null,
  });

  readonly #options = injectDeferred(OrigamiAvatarImageOptions);
  readonly #context = inject(AvatarContext);
  readonly #element = inject<ElementRef<HTMLImageElement>>(ElementRef).nativeElement;
  readonly #destroyRef = inject(DestroyRef);
  #registration: AvatarImageRegistration | null = null;
  #listening = false;

  /**
   * @internal The one effective source: the `src` attribute, the registration and its reset all
   * read it. `""` from replaced Options normalizes to null.
   */
  protected readonly source = computed(() => this.#options().src() || null);
  /** @internal `hidden` while there's nothing to show: `"idle"` or `"error"`. */
  protected readonly hiddenAttribute = computed(() => {
    const status = this.#context.status();

    if (status === "idle" || status === "error") {
      return "";
    }

    return null;
  });
  /** @internal `aria-hidden="true"` unless loaded, so only the Fallback is exposed meanwhile. */
  protected readonly ariaHidden = computed(() => {
    if (this.#context.status() === "loaded") {
      return null;
    }

    return "true";
  });

  constructor() {
    // Browser-only: render effects never run on the server. It runs after the render that wrote
    // the source's attribute, and again after each render that changed the source.
    afterRenderEffect(() => {
      this.source();

      if (!this.#listening) {
        this.#listen();
      }

      this.#reconcile();
    });
  }

  /** @internal Registers this Image once Angular has set its inputs; a second mounted Image fails. */
  ngOnInit(): void {
    this.#registration = this.#context.register(this.source, this.#destroyRef);
  }

  /** Native `load` and `error` only prompt a new look at the element; they decide nothing. */
  #listen(): void {
    const reconcile = (): void => {
      this.#reconcile();
    };

    this.#listening = true;
    this.#element.addEventListener("load", reconcile);
    this.#element.addEventListener("error", reconcile);
    this.#destroyRef.onDestroy(() => {
      this.#element.removeEventListener("load", reconcile);
      this.#element.removeEventListener("error", reconcile);
    });
  }

  /**
   * Records what the browser did with the current source, read from this element, never from an
   * event. Nothing without a source, before the attribute for the current source has rendered, or
   * while the element is still loading.
   */
  #reconcile(): void {
    const registration = this.#registration;
    const source = this.source();

    if (registration === null || source === null) {
      return;
    }

    const rendered = this.#element.getAttribute("src") === source;

    if (!rendered || !this.#element.complete) {
      return;
    }

    if (this.#element.naturalWidth > 0) {
      registration.observed.set("loaded");

      return;
    }

    registration.observed.set("error");
  }
}
