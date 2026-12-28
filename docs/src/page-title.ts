import { effect, inject } from "@angular/core";
import { Title } from "@angular/platform-browser";

/** Call once per page. */
export function pageTitle(title: () => string) {
  const titleService = inject(Title);

  effect(() => titleService.setTitle(`${title()} · loozo docs`));
}
