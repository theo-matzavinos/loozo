import { Component } from "@angular/core";
import {
  OrigamiHoverCard,
  OrigamiHoverCardContent,
  OrigamiHoverCardTrigger,
} from "@loozo/origami-ui/hover-card";

@Component({
  selector: "bench-root, bench-hover-card",
  imports: [OrigamiHoverCard, OrigamiHoverCardTrigger, OrigamiHoverCardContent],
  template: `
    <p>
      Reviewed by
      <span ogHoverCard>
        <a ogHoverCardTrigger href="/people/ada" id="bench-ada">&#64;ada</a>
        <span ogHoverCardContent role="dialog" aria-labelledby="bench-ada">
          <span>Ada Lovelace</span>
          <a href="/people/ada">View profile</a>
        </span>
      </span>
    </p>
  `,
})
export class Workload {}
