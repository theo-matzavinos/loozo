import type { DestroyRef } from "@angular/core";
import { Injectable } from "@angular/core";
import type { OrigamiCollapsibleState } from "@loozo/origami-ui/collapsible";
import { snapDisclosureConceal } from "../disclosure";

/**
 * An AccordionSingle's Panels, each with the state it follows. When the browser reveals one,
 * Origami's listener has already requested its item, so the selection closes another in the same
 * request: that one snaps closed too, before the browser scrolls to the match.
 */
@Injectable()
export class AccordionSinglePanels {
  readonly #panels = new Map<HTMLElement, OrigamiCollapsibleState>();

  register(host: HTMLElement, state: OrigamiCollapsibleState, destroyRef: DestroyRef): void {
    this.#panels.set(host, state);
    destroyRef.onDestroy(() => this.#panels.delete(host));
  }

  /**
   * Snaps closed every other Panel that's collapsed but still shown: the one the reveal's request
   * closed, or one still closing. A Panel the selection kept (a rejected or superseded request)
   * stays as it is.
   */
  concealOthers(revealed: HTMLElement): void {
    for (const [host, state] of this.#panels) {
      if (host !== revealed && !state.expanded() && !host.hasAttribute("hidden")) {
        snapDisclosureConceal(host);
      }
    }
  }
}
