import { Component } from "@angular/core";
import { RouterLink, RouterOutlet } from "@angular/router";
import { injectRoute as injectProducts } from "../../products/route.generated.js";
import { injectRoute } from "./route.generated.js";
import { destination as settings } from "./settings/destination.generated.js";

// Chat is a root branch beside products, not below it: products' handle can't bind here.
function productsFromChat(): string {
  try {
    injectProducts();

    return "bound";
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }

    return error.message;
  }
}

@Component({
  imports: [RouterLink, RouterOutlet],
  template: `
    <article id="chat">
      <p>Chat <span id="chat-id">{{ route.params().id }}</span></p>
      <nav>
        <a id="chat-next" [routerLink]="route.link({ params: { id: route.params().id + 1 } })">Next</a>
        <a id="chat-settings" [routerLink]="route.link({ to: settings, params: { id: route.params().id } })">Settings</a>
        <a id="chat-close" [routerLink]="route.link({ close: true })">×</a>
      </nav>
      <router-outlet />
    </article>
    <p id="chat-products">{{ products }}</p>
  `,
})
export default class Chat {
  readonly route = injectRoute();
  readonly settings = settings;
  readonly products = productsFromChat();
}
