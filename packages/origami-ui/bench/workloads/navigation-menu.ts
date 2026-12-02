import { Component } from "@angular/core";
import {
  OrigamiNavigationMenu,
  OrigamiNavigationMenuItem,
  OrigamiNavigationMenuLink,
  OrigamiNavigationMenuPanel,
  OrigamiNavigationMenuTrigger,
} from "@loozo/origami-ui/navigation-menu";

@Component({
  selector: "bench-root, bench-navigation-menu",
  imports: [
    OrigamiNavigationMenu,
    OrigamiNavigationMenuItem,
    OrigamiNavigationMenuTrigger,
    OrigamiNavigationMenuPanel,
    OrigamiNavigationMenuLink,
  ],
  template: `
    <nav ogNavigationMenu aria-label="Main">
      <ul>
        <li ogNavigationMenuItem value="products">
          <button ogNavigationMenuTrigger>Products</button>
          <ul ogNavigationMenuPanel>
            <li><a ogNavigationMenuLink href="/products/analytics">Analytics</a></li>
          </ul>
        </li>
        <li><a ogNavigationMenuLink href="/pricing">Pricing</a></li>
      </ul>
    </nav>
  `,
})
export class Workload {}
