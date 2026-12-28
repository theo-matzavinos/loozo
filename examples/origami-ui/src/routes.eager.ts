import type { Routes } from "@angular/router";
import { sharedRoutes } from "./shared-routes.js";

export const routes: Routes = [
  ...sharedRoutes,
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
    path: "number-field",
    loadComponent: () =>
      import("./fixtures/number-field.js").then((module) => module.NumberFieldFixture),
  },
  {
    path: "otp-field",
    loadComponent: () => import("./fixtures/otp-field.js").then((module) => module.OtpFieldFixture),
  },
  {
    path: "file-field",
    loadComponent: () =>
      import("./fixtures/file-field.js").then((module) => module.FileFieldFixture),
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
    path: "meter",
    loadComponent: () => import("./fixtures/meter.js").then((module) => module.MeterFixture),
  },
  {
    path: "pagination",
    loadComponent: () =>
      import("./fixtures/pagination.js").then((module) => module.PaginationFixture),
  },
  {
    path: "toc",
    loadComponent: () => import("./fixtures/toc.js").then((module) => module.TocFixture),
  },
  {
    path: "selection-indicator",
    loadComponent: () =>
      import("./fixtures/selection-indicator.js").then(
        (module) => module.SelectionIndicatorFixture,
      ),
  },
  {
    path: "query-field",
    loadComponent: () =>
      import("./fixtures/query-field.js").then((module) => module.QueryFieldFixture),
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
    path: "stepper",
    loadComponent: () => import("./fixtures/stepper.js").then((module) => module.StepperFixture),
  },
  {
    path: "sort",
    loadComponent: () => import("./fixtures/sort.js").then((module) => module.SortFixture),
  },
  {
    path: "fieldset",
    loadComponent: () => import("./fixtures/fieldset.js").then((module) => module.FieldsetFixture),
  },
  {
    path: "checkbox-group",
    loadComponent: () =>
      import("./fixtures/checkbox-group.js").then((module) => module.CheckboxGroupFixture),
  },
  {
    path: "rating",
    loadComponent: () => import("./fixtures/rating.js").then((module) => module.RatingFixture),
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
    path: "reorder",
    loadComponent: () => import("./fixtures/reorder.js").then((module) => module.ReorderFixture),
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
    path: "password-field",
    loadComponent: () =>
      import("./fixtures/password-field.js").then((module) => module.PasswordFieldFixture),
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
    path: "carousel",
    loadComponent: () => import("./fixtures/carousel.js").then((module) => module.CarouselFixture),
  },
];
