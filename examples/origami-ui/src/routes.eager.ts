import { Injector, inject } from "@angular/core";
import type { Routes } from "@angular/router";

export const routes: Routes = [
  {
    path: "core",
    loadComponent: () => import("./fixtures/core.js").then((module) => module.CoreFixture),
  },
  {
    path: "composition",
    loadComponent: () =>
      import("./fixtures/composition.js").then((module) => module.CompositionFixture),
  },
  {
    path: "popover",
    loadComponent: () => import("./fixtures/popover.js").then((module) => module.PopoverFixture),
  },
  {
    path: "tooltip",
    loadComponent: () => import("./fixtures/tooltip.js").then((module) => module.TooltipFixture),
  },
  {
    path: "field",
    loadComponent: () => import("./fixtures/field.js").then((module) => module.FieldFixture),
  },
  {
    path: "checkbox",
    loadComponent: () => import("./fixtures/checkbox.js").then((module) => module.CheckboxFixture),
  },
  {
    path: "switch",
    loadComponent: () => import("./fixtures/switch.js").then((module) => module.SwitchFixture),
  },
  {
    path: "toggle",
    loadComponent: () => import("./fixtures/toggle.js").then((module) => module.ToggleFixture),
  },
  {
    path: "group-field",
    loadComponent: () =>
      import("./fixtures/group-field.js").then((module) => module.GroupFieldFixture),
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
      import("./fixtures/dialog-swipe-split.js").then((module) => module.DialogSwipeSplitEager),
  },
  {
    path: "dialog",
    loadComponent: () => import("./fixtures/dialog.js").then((module) => module.DialogFixture),
  },
  {
    path: "dialog-open",
    loadComponent: () =>
      import("./fixtures/dialog-open.js").then((module) => module.DialogOpenFixture),
  },
  {
    path: "dialog-split",
    loadComponent: () =>
      import("./fixtures/dialog-split.js").then((module) => module.DialogSplitFixture),
  },
  {
    path: "alert-dialog",
    loadComponent: () =>
      import("./fixtures/alert-dialog.js").then((module) => module.AlertDialogFixture),
  },
  {
    path: "dialog-opener",
    loadComponent: () =>
      import("./fixtures/dialog-opener.js").then((module) => module.DialogOpenerFixture),
  },
  {
    path: "select",
    loadComponent: () => import("./fixtures/select.js").then((module) => module.SelectFixture),
  },
  {
    path: "calendar",
    loadComponent: () => import("./fixtures/calendar.js").then((module) => module.CalendarFixture),
  },
  {
    path: "date-field",
    loadComponent: () =>
      import("./fixtures/date-field.js").then((module) => module.DateFieldFixture),
  },
  {
    path: "date-picker",
    loadComponent: () =>
      import("./fixtures/date-picker.js").then((module) => module.DatePickerFixture),
  },
  {
    path: "date-time-picker",
    loadComponent: () =>
      import("./fixtures/date-picker-date-time.js").then(
        (module) => module.DatePickerDateTimeFixture,
      ),
  },
  {
    path: "time-field",
    loadComponent: () =>
      import("./fixtures/date-field-time.js").then((module) => module.TimeFieldFixture),
  },
  {
    path: "menu",
    loadComponent: () => import("./fixtures/menu.js").then((module) => module.MenuFixture),
  },
  {
    path: "combobox",
    loadComponent: () => import("./fixtures/combobox.js").then((module) => module.ComboboxFixture),
  },
  {
    path: "combobox-multiple",
    loadComponent: () =>
      import("./fixtures/combobox-multiple.js").then((module) => module.ComboboxMultipleFixture),
  },
  {
    path: "toast",
    loadComponent: () => import("./fixtures/toast.js").then((module) => module.ToastFixture),
  },
  {
    path: "slider",
    loadComponent: () => import("./fixtures/slider.js").then((module) => module.SliderFixture),
  },
  {
    path: "toast-modal",
    loadComponent: () =>
      import("./fixtures/toast-modal.js").then((module) => module.ToastModalFixture),
  },
  {
    path: "toast-replace",
    loadComponent: () =>
      import("./fixtures/toast-replace.js").then((module) => module.ToastReplaceFixture),
  },
  {
    path: "number-field",
    loadComponent: () =>
      import("./fixtures/number-field.js").then((module) => module.NumberFieldFixture),
  },
  {
    path: "otp-field",
    loadComponent: () => import("./fixtures/otp-field.js").then((module) => module.OtpFieldFixture),
  },
  {
    path: "otp-field-pin-pad",
    loadComponent: () =>
      import("./fixtures/otp-field-pin-pad.js").then((module) => module.OtpFieldPinPadFixture),
  },
  {
    path: "file-field",
    loadComponent: () =>
      import("./fixtures/file-field.js").then((module) => module.FileFieldFixture),
  },
  {
    path: "file-field-guarded",
    loadComponent: () =>
      import("./fixtures/file-field-guarded.js").then((module) => module.FileFieldGuardedFixture),
  },
  {
    path: "file-field-split",
    loadComponent: () =>
      import("./fixtures/file-field-split.js").then((module) => module.FileFieldSplitFixture),
  },
  {
    path: "progress",
    loadComponent: () => import("./fixtures/progress.js").then((module) => module.ProgressFixture),
  },
  {
    path: "progress-block",
    loadComponent: () =>
      import("./fixtures/progress-block.js").then((module) => module.ProgressBlockFixture),
  },
  {
    path: "avatar",
    loadComponent: () => import("./fixtures/avatar.js").then((module) => module.AvatarFixture),
  },
  {
    path: "avatar-split",
    loadComponent: () =>
      import("./fixtures/avatar-split.js").then((module) => module.AvatarSplitFixture),
  },
  {
    path: "scroll-area",
    loadComponent: () =>
      import("./fixtures/scroll-area.js").then((module) => module.ScrollAreaPage),
  },
  {
    path: "scroll-area-split",
    loadComponent: () =>
      import("./fixtures/scroll-area-split.js").then((module) => module.ScrollAreaSplitFixture),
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
    loadComponent: () => import("./fixtures/meter.js").then((module) => module.MeterFixture),
  },
  {
    path: "meter-block",
    loadComponent: () =>
      import("./fixtures/meter-block.js").then((module) => module.MeterBlockFixture),
  },
  {
    path: "pagination",
    loadComponent: () =>
      import("./fixtures/pagination.js").then((module) => module.PaginationFixture),
  },
  {
    path: "pagination-block",
    loadComponent: () =>
      import("./fixtures/pagination-block.js").then((module) => module.PaginationBlockFixture),
  },
  {
    path: "toc",
    loadComponent: () => import("./fixtures/toc.js").then((module) => module.TocFixture),
  },
  {
    path: "toc-block",
    loadComponent: () => import("./fixtures/toc-block.js").then((module) => module.TocBlockFixture),
  },
  {
    path: "selection-indicator",
    loadComponent: () =>
      import("./fixtures/selection-indicator.js").then(
        (module) => module.SelectionIndicatorFixture,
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
      import("./fixtures/query-field.js").then((module) => module.QueryFieldFixture),
  },
  {
    path: "query-field-split",
    loadComponent: () =>
      import("./fixtures/query-field-split.js").then((module) => module.QueryFieldSplitFixture),
  },
  {
    path: "menubar",
    loadComponent: () => import("./fixtures/menubar.js").then((module) => module.MenubarFixture),
  },
  {
    path: "context-menu",
    loadComponent: () =>
      import("./fixtures/context-menu.js").then((module) => module.ContextMenuFixture),
  },
  {
    path: "autocomplete",
    loadComponent: () =>
      import("./fixtures/autocomplete.js").then((module) => module.AutocompleteFixture),
  },
  {
    path: "autocomplete-server",
    loadComponent: () =>
      import("./fixtures/autocomplete-server.js").then(
        (module) => module.AutocompleteServerFixture,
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
      import("./fixtures/hover-card.js").then((module) => module.HoverCardFixture),
  },
  {
    path: "hover-card-server",
    loadComponent: () =>
      import("./fixtures/hover-card-server.js").then((module) => module.HoverCardServerFixture),
  },
  {
    path: "hover-card-split",
    loadComponent: () =>
      import("./fixtures/hover-card-split.js").then((module) => module.HoverCardSplitFixture),
  },
  {
    path: "navigation-menu",
    loadComponent: () =>
      import("./fixtures/navigation-menu.js").then((module) => module.NavigationMenuFixture),
  },
  {
    path: "navigation-menu-server",
    loadComponent: () =>
      import("./fixtures/navigation-menu-server.js").then(
        (module) => module.NavigationMenuServerFixture,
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
    loadComponent: () => import("./fixtures/stepper.js").then((module) => module.StepperFixture),
  },
  {
    path: "stepper-split",
    loadComponent: () =>
      import("./fixtures/stepper-split.js").then((module) => module.StepperSplitFixture),
  },
  {
    path: "sort",
    loadComponent: () => import("./fixtures/sort.js").then((module) => module.SortFixture),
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
    loadComponent: () => import("./fixtures/fieldset.js").then((module) => module.FieldsetFixture),
  },
  {
    path: "fieldset-split",
    loadComponent: () =>
      import("./fixtures/fieldset-split.js").then((module) => module.FieldsetSplitFixture),
  },
  {
    path: "checkbox-group",
    loadComponent: () =>
      import("./fixtures/checkbox-group.js").then((module) => module.CheckboxGroupFixture),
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
    loadComponent: () => import("./fixtures/rating.js").then((module) => module.RatingFixture),
  },
  {
    path: "rating-split",
    loadComponent: () =>
      import("./fixtures/rating-split.js").then((module) => module.RatingSplitFixture),
  },
  {
    path: "tree",
    loadComponent: () => import("./fixtures/tree.js").then((module) => module.TreeFixture),
  },
  {
    path: "color",
    loadComponent: () => import("./fixtures/color.js").then((module) => module.ColorFixture),
  },
  {
    path: "splitter",
    loadComponent: () => import("./fixtures/splitter.js").then((module) => module.SplitterFixture),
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
    loadComponent: () => import("./fixtures/reorder.js").then((module) => module.ReorderFixture),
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
      import("./fixtures/color-area.js").then((module) => module.ColorAreaFixture),
  },
  {
    path: "color-field",
    loadComponent: () =>
      import("./fixtures/color-field.js").then((module) => module.ColorFieldFixture),
  },
  {
    path: "color-field-split",
    loadComponent: () =>
      import("./fixtures/color-field-split.js").then((module) => module.ColorFieldSplitFixture),
  },
  {
    path: "password-field",
    loadComponent: () =>
      import("./fixtures/password-field.js").then((module) => module.PasswordFieldFixture),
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
      import("./fixtures/date-field-date-time.js").then((module) => module.DateTimeFieldFixture),
  },
  {
    path: "described-by",
    loadComponent: () =>
      import("./fixtures/described-by.js").then((module) => module.DescribedByFixture),
  },
  {
    path: "hydration",
    loadComponent: () =>
      import("./fixtures/seeds/eager-hydration-consumer.js").then(
        (module) => module.EagerHydrationConsumer,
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
    loadComponent: () => import("./fixtures/carousel.js").then((module) => module.CarouselFixture),
  },
  { path: "", pathMatch: "full", redirectTo: "core" },
];
