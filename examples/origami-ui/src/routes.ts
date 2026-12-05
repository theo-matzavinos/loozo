import { Injector, inject } from "@angular/core";
import type { Routes } from "@angular/router";

/** No eager fixture imports: each deferred route retains independent dependency analysis. */
export const routes: Routes = [
  {
    path: "core",
    loadComponent: () =>
      import("./fixtures/core-deferred.js").then((module) => module.CoreDeferred),
  },
  {
    path: "composition",
    loadComponent: () =>
      import("./fixtures/composition-deferred.js").then((module) => module.CompositionDeferred),
  },
  {
    path: "popover",
    loadComponent: () =>
      import("./fixtures/popover-deferred.js").then((module) => module.PopoverDeferred),
  },
  {
    path: "tooltip",
    loadComponent: () =>
      import("./fixtures/tooltip-deferred.js").then((module) => module.TooltipDeferred),
  },
  {
    path: "field",
    loadComponent: () =>
      import("./fixtures/field-deferred.js").then((module) => module.FieldDeferred),
  },
  {
    path: "checkbox",
    loadComponent: () =>
      import("./fixtures/checkbox-deferred.js").then((module) => module.CheckboxDeferred),
  },
  {
    path: "switch",
    loadComponent: () =>
      import("./fixtures/switch-deferred.js").then((module) => module.SwitchDeferred),
  },
  {
    path: "toggle",
    loadComponent: () =>
      import("./fixtures/toggle-deferred.js").then((module) => module.ToggleDeferred),
  },
  {
    path: "group-field",
    loadComponent: () =>
      import("./fixtures/group-field-deferred.js").then((module) => module.GroupFieldDeferred),
  },
  {
    path: "dialog-swipe",
    loadComponent: () =>
      import("./fixtures/dialog-swipe.js").then((module) => module.DialogSwipeFixture),
  },
  {
    path: "dialog-swipe-reentry",
    loadComponent: () =>
      import("./fixtures/dialog-swipe-reentry.js").then((module) => module.DialogSwipeReentry),
  },
  {
    path: "dialog-swipe-split",
    loadComponent: () =>
      import("./fixtures/dialog-swipe-split.js").then((module) => module.DialogSwipeSplit),
  },
  {
    path: "dialog",
    loadComponent: () =>
      import("./fixtures/dialog-deferred.js").then((module) => module.DialogDeferred),
  },
  {
    path: "dialog-open",
    loadComponent: () =>
      import("./fixtures/dialog-open-deferred.js").then((module) => module.DialogOpenDeferred),
  },
  {
    path: "dialog-split",
    loadComponent: () =>
      import("./fixtures/dialog-split-deferred.js").then((module) => module.DialogSplitDeferred),
  },
  {
    path: "alert-dialog",
    loadComponent: () =>
      import("./fixtures/alert-dialog-deferred.js").then((module) => module.AlertDialogDeferred),
  },
  {
    path: "dialog-opener",
    loadComponent: () =>
      import("./fixtures/dialog-opener-deferred.js").then((module) => module.DialogOpenerDeferred),
  },
  {
    path: "select",
    loadComponent: () =>
      import("./fixtures/select-deferred.js").then((module) => module.SelectDeferred),
  },
  {
    path: "calendar",
    loadComponent: () =>
      import("./fixtures/calendar-deferred.js").then((module) => module.CalendarDeferred),
  },
  {
    path: "date-field",
    loadComponent: () =>
      import("./fixtures/date-field-deferred.js").then((module) => module.DateFieldDeferred),
  },
  {
    path: "date-picker",
    loadComponent: () =>
      import("./fixtures/date-picker-deferred.js").then((module) => module.DatePickerDeferred),
  },
  {
    path: "date-time-picker",
    loadComponent: () =>
      import("./fixtures/date-picker-date-time-deferred.js").then(
        (module) => module.DatePickerDateTimeDeferred,
      ),
  },
  {
    path: "time-field",
    loadComponent: () =>
      import("./fixtures/date-field-time-deferred.js").then((module) => module.TimeFieldDeferred),
  },
  {
    path: "menu",
    loadComponent: () =>
      import("./fixtures/menu-deferred.js").then((module) => module.MenuDeferred),
  },
  {
    path: "combobox",
    loadComponent: () =>
      import("./fixtures/combobox-deferred.js").then((module) => module.ComboboxDeferred),
  },
  {
    path: "combobox-multiple",
    loadComponent: () =>
      import("./fixtures/combobox-multiple-deferred.js").then(
        (module) => module.ComboboxMultipleDeferred,
      ),
  },
  {
    path: "toast",
    loadComponent: () =>
      import("./fixtures/toast-deferred.js").then((module) => module.ToastDeferred),
  },
  {
    path: "slider",
    loadComponent: () =>
      import("./fixtures/slider-deferred.js").then((module) => module.SliderDeferred),
  },
  {
    path: "toast-modal",
    loadComponent: () =>
      import("./fixtures/toast-modal-deferred.js").then((module) => module.ToastModalDeferred),
  },
  {
    path: "toast-replace",
    loadComponent: () =>
      import("./fixtures/toast-replace.js").then((module) => module.ToastReplaceFixture),
  },
  {
    path: "number-field",
    loadComponent: () =>
      import("./fixtures/number-field-deferred.js").then((module) => module.NumberFieldDeferred),
  },
  {
    path: "otp-field",
    loadComponent: () =>
      import("./fixtures/otp-field-deferred.js").then((module) => module.OtpFieldDeferred),
  },
  {
    path: "otp-field-pin-pad",
    loadComponent: () =>
      import("./fixtures/otp-field-pin-pad.js").then((module) => module.OtpFieldPinPadFixture),
  },
  {
    path: "file-field",
    loadComponent: () =>
      import("./fixtures/file-field-deferred.js").then((module) => module.FileFieldDeferred),
  },
  {
    path: "file-field-guarded",
    loadComponent: () =>
      import("./fixtures/file-field-guarded.js").then((module) => module.FileFieldGuardedFixture),
  },
  {
    path: "file-field-split",
    loadComponent: () =>
      import("./fixtures/file-field-split-deferred.js").then(
        (module) => module.FileFieldSplitDeferred,
      ),
  },
  {
    path: "progress",
    loadComponent: () =>
      import("./fixtures/progress-deferred.js").then((module) => module.ProgressDeferred),
  },
  {
    path: "progress-block",
    loadComponent: () =>
      import("./fixtures/progress-block.js").then((module) => module.ProgressBlockFixture),
  },
  {
    path: "avatar",
    loadComponent: () =>
      import("./fixtures/avatar-deferred.js").then((module) => module.AvatarDeferred),
  },
  {
    path: "avatar-split",
    loadComponent: () =>
      import("./fixtures/avatar-split-deferred.js").then((module) => module.AvatarSplitDeferred),
  },
  {
    path: "scroll-area",
    loadComponent: () =>
      import("./fixtures/scroll-area-deferred.js").then((module) => module.ScrollAreaDeferred),
  },
  {
    path: "scroll-area-split",
    loadComponent: () =>
      import("./fixtures/scroll-area-split-deferred.js").then(
        (module) => module.ScrollAreaSplitDeferred,
      ),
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
    path: "meter",
    loadComponent: () =>
      import("./fixtures/meter-deferred.js").then((module) => module.MeterDeferred),
  },
  {
    path: "meter-block",
    loadComponent: () =>
      import("./fixtures/meter-block.js").then((module) => module.MeterBlockFixture),
  },
  {
    path: "pagination",
    loadComponent: () =>
      import("./fixtures/pagination-deferred.js").then((module) => module.PaginationDeferred),
  },
  {
    path: "pagination-block",
    loadComponent: () =>
      import("./fixtures/pagination-block.js").then((module) => module.PaginationBlockFixture),
  },
  {
    path: "toc",
    loadComponent: () => import("./fixtures/toc-deferred.js").then((module) => module.TocDeferred),
  },
  {
    path: "toc-block",
    loadComponent: () => import("./fixtures/toc-block.js").then((module) => module.TocBlockFixture),
  },
  {
    path: "selection-indicator",
    loadComponent: () =>
      import("./fixtures/selection-indicator-deferred.js").then(
        (module) => module.SelectionIndicatorDeferred,
      ),
  },
  {
    path: "selection-indicator-split",
    loadComponent: () =>
      import("./fixtures/selection-indicator-split.js").then(
        (module) => module.SelectionIndicatorSplitFixture,
      ),
  },
  {
    path: "query-field",
    loadComponent: () =>
      import("./fixtures/query-field-deferred.js").then((module) => module.QueryFieldDeferred),
  },
  {
    path: "query-field-split",
    loadComponent: () =>
      import("./fixtures/query-field-split.js").then((module) => module.QueryFieldSplitFixture),
  },
  {
    path: "menubar",
    loadComponent: () =>
      import("./fixtures/menubar-deferred.js").then((module) => module.MenubarDeferred),
  },
  {
    path: "context-menu",
    loadComponent: () =>
      import("./fixtures/context-menu-deferred.js").then((module) => module.ContextMenuDeferred),
  },
  {
    path: "autocomplete",
    loadComponent: () =>
      import("./fixtures/autocomplete-deferred.js").then((module) => module.AutocompleteDeferred),
  },
  {
    path: "autocomplete-server",
    loadComponent: () =>
      import("./fixtures/autocomplete-deferred.js").then(
        (module) => module.AutocompleteServerDeferred,
      ),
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
    path: "hover-card",
    loadComponent: () =>
      import("./fixtures/hover-card-deferred.js").then((module) => module.HoverCardDeferred),
  },
  {
    path: "hover-card-server",
    loadComponent: () =>
      import("./fixtures/hover-card-deferred.js").then((module) => module.HoverCardServerDeferred),
  },
  {
    path: "hover-card-split",
    loadComponent: () =>
      import("./fixtures/hover-card-split.js").then((module) => module.HoverCardSplitFixture),
  },
  {
    path: "navigation-menu",
    loadComponent: () =>
      import("./fixtures/navigation-menu-deferred.js").then(
        (module) => module.NavigationMenuDeferred,
      ),
  },
  {
    path: "navigation-menu-server",
    loadComponent: () =>
      import("./fixtures/navigation-menu-deferred.js").then(
        (module) => module.NavigationMenuServerDeferred,
      ),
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
    path: "stepper",
    loadComponent: () =>
      import("./fixtures/stepper-deferred.js").then((module) => module.StepperDeferred),
  },
  {
    path: "stepper-split",
    loadComponent: () =>
      import("./fixtures/stepper-split.js").then((module) => module.StepperSplitFixture),
  },
  {
    path: "sort",
    loadComponent: () =>
      import("./fixtures/sort-deferred.js").then((module) => module.SortDeferred),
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
    path: "fieldset",
    loadComponent: () =>
      import("./fixtures/fieldset-deferred.js").then((module) => module.FieldsetDeferred),
  },
  {
    path: "fieldset-split",
    loadComponent: () =>
      import("./fixtures/fieldset-split.js").then((module) => module.FieldsetSplitFixture),
  },
  {
    path: "checkbox-group",
    loadComponent: () =>
      import("./fixtures/checkbox-group-deferred.js").then(
        (module) => module.CheckboxGroupDeferred,
      ),
  },
  {
    path: "checkbox-group-split",
    loadComponent: () =>
      import("./fixtures/checkbox-group-split.js").then(
        (module) => module.CheckboxGroupSplitFixture,
      ),
  },
  {
    path: "rating",
    loadComponent: () =>
      import("./fixtures/rating-deferred.js").then((module) => module.RatingDeferred),
  },
  {
    path: "rating-split",
    loadComponent: () =>
      import("./fixtures/rating-split.js").then((module) => module.RatingSplitFixture),
  },
  {
    path: "tree",
    loadComponent: () =>
      import("./fixtures/tree-deferred.js").then((module) => module.TreeDeferred),
  },
  {
    path: "color",
    loadComponent: () =>
      import("./fixtures/color-deferred.js").then((module) => module.ColorDeferred),
  },
  {
    path: "splitter",
    loadComponent: () =>
      import("./fixtures/splitter-deferred.js").then((module) => module.SplitterDeferred),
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
    path: "reorder",
    loadComponent: () =>
      import("./fixtures/reorder-deferred.js").then((module) => module.ReorderDeferred),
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
    path: "color-area",
    loadComponent: () =>
      import("./fixtures/color-area-deferred.js").then((module) => module.ColorAreaDeferred),
  },
  {
    path: "color-field",
    loadComponent: () =>
      import("./fixtures/color-field-deferred.js").then((module) => module.ColorFieldDeferred),
  },
  {
    path: "color-field-split",
    loadComponent: () =>
      import("./fixtures/color-field-split.js").then((module) => module.ColorFieldSplitFixture),
  },
  {
    path: "password-field",
    loadComponent: () =>
      import("./fixtures/password-field-deferred.js").then(
        (module) => module.PasswordFieldDeferred,
      ),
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
    path: "calendar-probe-speech",
    loadComponent: () =>
      import("./fixtures/calendar-probe-speech.js").then(
        (module) => module.CalendarProbeSpeechFixture,
      ),
  },
  {
    path: "date-field-speech",
    loadComponent: () =>
      import("./fixtures/date-field-speech.js").then((module) => module.DateFieldSpeechFixture),
  },
  {
    path: "date-time-field",
    loadComponent: () =>
      import("./fixtures/date-field-date-time-deferred.js").then(
        (module) => module.DateTimeFieldDeferred,
      ),
  },
  {
    path: "described-by",
    loadComponent: () =>
      import("./fixtures/described-by-deferred.js").then((module) => module.DescribedByDeferred),
  },
  {
    path: "hydration",
    loadComponent: () =>
      import("./fixtures/seeds/hydration-consumer.js").then(
        (module) => module.IncrementalHydrationConsumer,
      ),
  },
  {
    path: "nested",
    loadComponent: () => import("./fixtures/nested.js").then((module) => module.NestedHydration),
  },
  {
    path: "errors",
    loadComponent: () => import("./fixtures/errors.js").then((module) => module.ErrorFixture),
  },
  {
    path: "carousel",
    loadComponent: () =>
      import("./fixtures/carousel-deferred.js").then((module) => module.CarouselDeferred),
  },
  { path: "", pathMatch: "full", redirectTo: "core" },
];
