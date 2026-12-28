import type { Routes } from "@angular/router";
import { sharedRoutes } from "./shared-routes.js";

/** No eager fixture imports: each deferred route retains independent dependency analysis. */
export const routes: Routes = [
  ...sharedRoutes,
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
    path: "file-field",
    loadComponent: () =>
      import("./fixtures/file-field-deferred.js").then((module) => module.FileFieldDeferred),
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
    path: "meter",
    loadComponent: () =>
      import("./fixtures/meter-deferred.js").then((module) => module.MeterDeferred),
  },
  {
    path: "pagination",
    loadComponent: () =>
      import("./fixtures/pagination-deferred.js").then((module) => module.PaginationDeferred),
  },
  {
    path: "toc",
    loadComponent: () => import("./fixtures/toc-deferred.js").then((module) => module.TocDeferred),
  },
  {
    path: "selection-indicator",
    loadComponent: () =>
      import("./fixtures/selection-indicator-deferred.js").then(
        (module) => module.SelectionIndicatorDeferred,
      ),
  },
  {
    path: "query-field",
    loadComponent: () =>
      import("./fixtures/query-field-deferred.js").then((module) => module.QueryFieldDeferred),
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
    path: "stepper",
    loadComponent: () =>
      import("./fixtures/stepper-deferred.js").then((module) => module.StepperDeferred),
  },
  {
    path: "sort",
    loadComponent: () =>
      import("./fixtures/sort-deferred.js").then((module) => module.SortDeferred),
  },
  {
    path: "fieldset",
    loadComponent: () =>
      import("./fixtures/fieldset-deferred.js").then((module) => module.FieldsetDeferred),
  },
  {
    path: "checkbox-group",
    loadComponent: () =>
      import("./fixtures/checkbox-group-deferred.js").then(
        (module) => module.CheckboxGroupDeferred,
      ),
  },
  {
    path: "rating",
    loadComponent: () =>
      import("./fixtures/rating-deferred.js").then((module) => module.RatingDeferred),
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
    path: "reorder",
    loadComponent: () =>
      import("./fixtures/reorder-deferred.js").then((module) => module.ReorderDeferred),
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
    path: "password-field",
    loadComponent: () =>
      import("./fixtures/password-field-deferred.js").then(
        (module) => module.PasswordFieldDeferred,
      ),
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
    path: "carousel",
    loadComponent: () =>
      import("./fixtures/carousel-deferred.js").then((module) => module.CarouselDeferred),
  },
];
