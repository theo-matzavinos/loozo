import { Component, input } from "@angular/core";
import {
  OrigamiNavigationMenu,
  OrigamiNavigationMenuItem,
  OrigamiNavigationMenuLink,
  OrigamiNavigationMenuPanel,
  OrigamiNavigationMenuTrigger,
} from "@loozo/origami-ui/navigation-menu";

// A site header: each panel is a plain list of links that Tab walks in order. Docs keeps its own
// link and adds a Trigger next to it, named for what it reveals. Pricing is a link alone, so it
// needs no Item.
@Component({
  selector: "app-site-header",
  imports: [
    OrigamiNavigationMenu,
    OrigamiNavigationMenuItem,
    OrigamiNavigationMenuTrigger,
    OrigamiNavigationMenuPanel,
    OrigamiNavigationMenuLink,
  ],
  template: `
    <nav ogNavigationMenu aria-label="Main" [openDelay]="openDelay()" [closeDelay]="closeDelay()">
      <ul class="list">
        <li ogNavigationMenuItem value="products" class="item">
          <button ogNavigationMenuTrigger class="trigger">Products</button>
          <ul ogNavigationMenuPanel class="panel">
            <li><a ogNavigationMenuLink href="/products/analytics">Analytics</a></li>
            <li><a ogNavigationMenuLink href="/products/automation">Automation</a></li>
            <li><a ogNavigationMenuLink href="/products/reports">Reports</a></li>
          </ul>
        </li>
        <li ogNavigationMenuItem value="docs" class="item">
          <a ogNavigationMenuLink href="/docs">Docs</a>
          <button ogNavigationMenuTrigger class="trigger" aria-label="More Docs pages"></button>
          <ul ogNavigationMenuPanel class="panel">
            <li><a ogNavigationMenuLink href="/docs/start">Getting started</a></li>
            <li><a ogNavigationMenuLink href="/docs/guides">Guides</a></li>
          </ul>
        </li>
        <li class="item"><a ogNavigationMenuLink href="/pricing">Pricing</a></li>
      </ul>
    </nav>
  `,
  styles: `
    .list {
      display: flex;
      gap: 1rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .item {
      position: relative;
      display: flex;
      align-items: center;
      gap: 0.25rem;
    }

    .trigger {
      border: 0;
      background: none;
      font: inherit;
      cursor: pointer;
    }

    .trigger::after {
      content: "▾";
      margin-inline-start: 0.25rem;
    }

    .trigger[aria-expanded="true"]::after {
      content: "▴";
    }

    .panel {
      position: absolute;
      top: 100%;
      inset-inline-start: 0;
      z-index: 1;
      min-width: 12rem;
      margin: 0.25rem 0 0;
      padding: 0.5rem;
      border: 1px solid #d0d0d0;
      border-radius: 0.5rem;
      background: #ffffff;
      color: #1b1b1b;
      list-style: none;
    }

    .panel a {
      display: block;
      padding: 0.25rem 0.5rem;
    }

    @media (prefers-reduced-motion: no-preference) {
      .panel[data-leaving] {
        animation: fade 120ms ease-in reverse;
      }

      .panel[data-entering] {
        animation: fade 120ms ease-out;
      }
    }

    @keyframes fade {
      from {
        opacity: 0;
      }
    }
  `,
})
export class SiteHeader {
  readonly openDelay = input(200);
  readonly closeDelay = input(150);
}
