import { Injector, inject } from "@angular/core";
import type { Routes } from "@angular/router";

/** The pages the incremental and the eager builds load the same way. */
export const sharedRoutes: Routes = [
  {
    path: "dialog-swipe",
    loadComponent: () =>
      import("./fixtures/dialog-swipe.js").then((module) => module.DialogSwipeFixture),
  },
  {
    path: "toast-replace",
    loadComponent: () =>
      import("./fixtures/toast-replace.js").then((module) => module.ToastReplaceFixture),
  },
  {
    path: "otp-field-pin-pad",
    loadComponent: () =>
      import("./fixtures/otp-field-pin-pad.js").then((module) => module.OtpFieldPinPadFixture),
  },
  {
    path: "file-field-guarded",
    loadComponent: () =>
      import("./fixtures/file-field-guarded.js").then((module) => module.FileFieldGuardedFixture),
  },
  {
    path: "progress-block",
    loadComponent: () =>
      import("./fixtures/progress-block.js").then((module) => module.ProgressBlockFixture),
  },
  {
    path: "scroll-area-triggers",
    loadComponent: () =>
      import("./fixtures/scroll-area-triggers.js").then(
        (module) => module.ScrollAreaTriggersFixture,
      ),
  },
  {
    path: "scroll-area-hydration",
    loadComponent: () =>
      import("./fixtures/scroll-area-hydration.js").then(
        (module) => module.ScrollAreaHydrationFixture,
      ),
  },
  {
    path: "scroll-area-appeal",
    loadComponent: () =>
      import("./fixtures/scroll-area-appeal.js").then((module) => module.ScrollAreaAppealFixture),
  },
  {
    path: "meter-block",
    loadComponent: () =>
      import("./fixtures/meter-block.js").then((module) => module.MeterBlockFixture),
  },
  {
    path: "pagination-block",
    loadComponent: () =>
      import("./fixtures/pagination-block.js").then((module) => module.PaginationBlockFixture),
  },
  {
    path: "toc-block",
    loadComponent: () => import("./fixtures/toc-block.js").then((module) => module.TocBlockFixture),
  },
  {
    path: "selection-indicator-split",
    loadComponent: () =>
      import("./fixtures/selection-indicator-split.js").then(
        (module) => module.SelectionIndicatorSplitFixture,
      ),
  },
  {
    path: "query-field-split",
    loadComponent: () =>
      import("./fixtures/query-field-split.js").then((module) => module.QueryFieldSplitFixture),
  },
  {
    path: "search",
    loadComponent: () =>
      import("./fixtures/autocomplete-search.js").then((module) => module.AutocompleteSearchResult),
  },
  {
    path: "autocomplete-split",
    loadComponent: () =>
      import("./fixtures/autocomplete-split.js").then((module) => module.AutocompleteSplitFixture),
  },
  {
    path: "hover-card-split",
    loadComponent: () =>
      import("./fixtures/hover-card-split.js").then((module) => module.HoverCardSplitFixture),
  },
  {
    path: "navigation-menu-split",
    loadComponent: () =>
      import("./fixtures/navigation-menu-split.js").then(
        (module) => module.NavigationMenuSplitFixture,
      ),
  },
  {
    path: "context-menu-split",
    loadComponent: () =>
      import("./fixtures/context-menu-split.js").then((module) => module.ContextMenuSplitFixture),
  },
  {
    path: "menubar-split",
    loadComponent: () =>
      import("./fixtures/menubar-split.js").then((module) => module.MenubarSplitFixture),
  },
  {
    path: "stepper-split",
    loadComponent: () =>
      import("./fixtures/stepper-split.js").then((module) => module.StepperSplitFixture),
  },
  {
    path: "sort-links",
    // SH8: the guard reruns on every query change, so a fixture switch can refuse a navigation.
    runGuardsAndResolvers: "always",
    canActivate: [
      () => {
        const injector = inject(Injector);

        return import("./fixtures/sort-gate.js").then((module) =>
          module.allowSortNavigation(injector),
        );
      },
    ],
    loadComponent: () =>
      import("./fixtures/sort-links.js").then((module) => module.SortLinksFixture),
  },
  {
    path: "sort-block",
    loadComponent: () =>
      import("./fixtures/sort-block.js").then((module) => module.SortBlockFixture),
  },
  {
    path: "fieldset-split",
    loadComponent: () =>
      import("./fixtures/fieldset-split.js").then((module) => module.FieldsetSplitFixture),
  },
  {
    path: "checkbox-group-split",
    loadComponent: () =>
      import("./fixtures/checkbox-group-split.js").then(
        (module) => module.CheckboxGroupSplitFixture,
      ),
  },
  {
    path: "rating-split",
    loadComponent: () =>
      import("./fixtures/rating-split.js").then((module) => module.RatingSplitFixture),
  },
  {
    path: "reorder-composer",
    loadComponent: () =>
      import("./fixtures/reorder-composer.js").then((module) => module.ReorderComposerFixture),
  },
  {
    path: "reorder-split",
    loadComponent: () =>
      import("./fixtures/reorder-split.js").then((module) => module.ReorderSplitFixture),
  },
  {
    path: "splitter-split",
    loadComponent: () =>
      import("./fixtures/splitter-split.js").then((module) => module.SplitterSplitFixture),
  },
  {
    path: "splitter-composer",
    loadComponent: () =>
      import("./fixtures/splitter-composer.js").then((module) => module.SplitterComposerFixture),
  },
  {
    path: "color-field-split",
    loadComponent: () =>
      import("./fixtures/color-field-split.js").then((module) => module.ColorFieldSplitFixture),
  },
  {
    path: "password-field-block",
    loadComponent: () =>
      import("./fixtures/password-field-block.js").then(
        (module) => module.PasswordFieldBlockFixture,
      ),
  },
  {
    path: "toast-speech",
    loadComponent: () =>
      import("./fixtures/toast-speech.js").then((module) => module.ToastSpeechFixture),
  },
  {
    path: "menu-speech",
    loadComponent: () =>
      import("./fixtures/menu-speech.js").then((module) => module.MenuSpeechFixture),
  },
  {
    path: "calendar-speech",
    loadComponent: () =>
      import("./fixtures/calendar-speech.js").then((module) => module.CalendarSpeechFixture),
  },
  {
    path: "date-field-speech",
    loadComponent: () =>
      import("./fixtures/date-field-speech.js").then((module) => module.DateFieldSpeechFixture),
  },
  {
    path: "nested",
    loadComponent: () => import("./fixtures/nested.js").then((module) => module.NestedHydration),
  },
  {
    path: "errors",
    loadComponent: () => import("./fixtures/errors.js").then((module) => module.ErrorFixture),
  },
  { path: "", pathMatch: "full", redirectTo: "core" },
];
