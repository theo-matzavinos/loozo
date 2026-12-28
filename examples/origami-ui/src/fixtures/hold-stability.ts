import { isPlatformBrowser } from "@angular/common";
import { DOCUMENT, PLATFORM_ID, PendingTasks, inject } from "@angular/core";

/**
 * In the browser, with `?hold-stability` in the URL, a pending task that keeps the application
 * unstable until the returned function runs: eager hydration replays the events that reached the
 * server's elements only once the application is stable (NF12, FF7). Null otherwise.
 */
export function holdStability(): (() => void) | null {
  if (!isPlatformBrowser(inject(PLATFORM_ID))) {
    return null;
  }

  const query = new URLSearchParams(inject(DOCUMENT).location.search);

  if (!query.has("hold-stability")) {
    return null;
  }

  return inject(PendingTasks).add();
}
