import { Component, inject } from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import { HydrationUnit } from "./hydration-unit.js";
import { HoverTooltip } from "../hover-tooltip.js";

@Component({
  selector: "acceptance-incremental-hydration",
  imports: [HydrationUnit, HoverTooltip],
  template: `
    <h1>Incremental hydration</h1>
    <p>Hydrate B before A. C must remain dehydrated while its server identities stay unique.</p>
    @defer (hydrate on interaction) {
      <acceptance-hydration-unit label="A" />
    } @placeholder {
      <p>Block A placeholder for client-only navigation</p>
    }
    @defer (hydrate on interaction) {
      <acceptance-hydration-unit label="B" [dismissible]="dismissibleB" />
    } @placeholder {
      <p>Block B placeholder for client-only navigation</p>
    }
    @defer (hydrate on interaction) {
      <acceptance-hydration-unit label="C" [initiallyPresent]="false" />
    } @placeholder {
      <p>Block C placeholder for client-only navigation</p>
    }
    <!-- N14: hover before hydration isn't replayed, so the hover that hydrates this block doesn't open its Tooltip. -->
    @defer (hydrate on hover) {
      <acceptance-hover-tooltip />
    } @placeholder {
      <p>Hover block placeholder for client-only navigation</p>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        color-scheme: dark;
        background: #141414;
        color: #eeeeee;
        padding: 1rem;
        font-family: system-ui, sans-serif;
      }
    `,
  ],
})
export class IncrementalHydrationConsumer {
  /** `?dismissible=B`: the Popover Trigger replay case, with A and C still protected. */
  readonly dismissibleB = inject(ActivatedRoute).snapshot.queryParamMap.get("dismissible") === "B";
}
