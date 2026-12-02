import { Component, input } from "@angular/core";
import { injectUniqueId } from "@loozo/origami-ui/utils";
import {
  OrigamiHoverCard,
  OrigamiHoverCardContent,
  OrigamiHoverCardTrigger,
} from "@loozo/origami-ui/hover-card";

// The link keeps its own name and destination; the card previews it and names itself after it.
// Everything in the card is also on the profile page.
@Component({
  selector: "app-profile-preview",
  imports: [OrigamiHoverCard, OrigamiHoverCardTrigger, OrigamiHoverCardContent],
  template: `
    <p>
      The change was reviewed by
      <span ogHoverCard [openDelay]="openDelay()" [closeDelay]="closeDelay()">
        <a ogHoverCardTrigger href="/people/ada" [id]="linkId">&#64;ada</a>
        <span
          ogHoverCardContent
          class="card"
          role="dialog"
          [attr.aria-labelledby]="linkId"
          align="start"
          [gap]="8"
        >
          <span class="name">Ada Lovelace</span>
          <span class="role">Maintainer · 412 commits</span>
          <a href="/people/ada">View profile</a>
        </span>
      </span>
      and merged on Tuesday.
    </p>
  `,
  styles: `
    .card {
      box-sizing: border-box;
      width: 16rem;
      padding: 0.75rem;
      border: 1px solid #d0d0d0;
      border-radius: 0.5rem;
      background: #ffffff;
      color: #1b1b1b;
    }

    .card:popover-open {
      display: grid;
      gap: 0.25rem;
    }

    .name {
      font-weight: 600;
    }

    .card[data-entering] {
      animation: fade 120ms ease-out;
    }

    @keyframes fade {
      from {
        opacity: 0;
      }
    }
  `,
})
export class ProfilePreview {
  /** One per instance, so each card names its own link. */
  protected readonly linkId = injectUniqueId("profile-link");
  readonly openDelay = input(600);
  readonly closeDelay = input(300);
}
