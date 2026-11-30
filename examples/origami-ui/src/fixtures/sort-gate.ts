import { Injectable, signal } from "@angular/core";
import type { Injector } from "@angular/core";

/** SH8: a fixture-owned switch that makes the sort links' route refuse its next navigations. */
@Injectable({ providedIn: "root" })
export class SortNavigationGate {
  readonly blocked = signal(false);
}

/** The sort links route's guard, which reruns on every query change. */
export function allowSortNavigation(injector: Injector): boolean {
  return !injector.get(SortNavigationGate).blocked();
}
