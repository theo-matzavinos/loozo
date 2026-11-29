import { DestroyRef, Directive, computed, inject, input } from "@angular/core";
import type { OnInit } from "@angular/core";
import { injectDeferred } from "@loozo/origami-ui/utils";
import { TocContext } from "./toc-context";
import { OrigamiTocLinkOptions } from "./toc-link-options";

/**
 * A table of contents link: it names the heading it points to and gets marked with
 * `aria-current="location"` and an empty `data-current` while that heading is the reader's
 * location. It never touches `href`, `routerLink`, `fragment` or focus and adds no listener:
 * navigation is the anchor's or the router's, and the mark follows the scroll position the jump
 * produces.
 *
 * Requires a nearest table of contents root (`ogToc`). Don't co-apply it with another part that
 * binds `aria-current`, such as a Pagination link: one attribute can't carry both marks.
 *
 * @example
 * ```html
 * <a [ogTocLink]="entry.id" [routerLink]="[]" [fragment]="entry.id">{{ entry.text }}</a>
 * ```
 */
@Directive({
  selector: "a[ogTocLink]",
  providers: [OrigamiTocLinkOptions.provideExisting(() => OrigamiTocLink)],
  host: {
    "[attr.aria-current]": "currentAria()",
    "[attr.data-current]": "currentAttribute()",
  },
})
export class OrigamiTocLink implements OrigamiTocLinkOptions, OnInit {
  /**
   * Own heading ID, required: its write type admits a string only. Replaced Options supply the
   * effective heading instead; a composer still exposes and binds this input, because Angular
   * rejects an unexposed required host-directive input.
   */
  readonly heading = input.required<string>({ alias: "ogTocLink" });

  readonly #context = inject(TocContext);
  readonly #options = injectDeferred(OrigamiTocLinkOptions);
  readonly #destroyRef = inject(DestroyRef);

  readonly #current = computed(() => {
    const current = this.#context.current();

    if (current === null) {
      return false;
    }

    return current === this.#options().heading();
  });

  /** @internal The current mark. */
  protected readonly currentAria = computed(() => {
    if (this.#current()) {
      return "location";
    }

    return null;
  });
  /** @internal The current marker. */
  protected readonly currentAttribute = computed(() => {
    if (this.#current()) {
      return "";
    }

    return null;
  });

  /** @internal Registers the effective heading once Angular has set the inputs. */
  ngOnInit(): void {
    this.#context.register(this.#options().heading, this.#destroyRef);
  }
}
