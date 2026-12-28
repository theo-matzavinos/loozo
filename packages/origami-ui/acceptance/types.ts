import { signal, type ProviderToken } from "@angular/core";
import type * as OrigamiRoot from "@loozo/origami-ui";
import { injectDeferred, injectUniqueId, injectUniqueValue } from "@loozo/origami-ui/utils";
import type { OrigamiCollectionState } from "@loozo/origami-ui/collection";
import type { OrigamiPresenceState } from "@loozo/origami-ui/presence";
import type {
  OrigamiCollapsiblePanel,
  OrigamiCollapsibleState,
} from "@loozo/origami-ui/collapsible";
import type {
  OrigamiAccordionOptions,
  OrigamiAccordionState,
  OrigamiAccordionItem,
  OrigamiAccordionPanel,
} from "@loozo/origami-ui/accordion";
import {
  OrigamiAccordionSingleOptions,
  OrigamiAccordionMultipleOptions,
  OrigamiAccordionItemOptions,
} from "@loozo/origami-ui/accordion";
import type {
  OrigamiPopoverContentOptions,
  OrigamiPopoverTriggerOptions,
  OrigamiPopoverSide,
  OrigamiPopoverState,
} from "@loozo/origami-ui/popover";
import { OrigamiToggleOptions, type OrigamiToggleState } from "@loozo/origami-ui/toggle";
import type {
  OrigamiToggleGroupSingleOptions,
  OrigamiToggleGroupMultipleOptions,
  OrigamiToggleGroupItem,
  OrigamiToggleGroupState,
} from "@loozo/origami-ui/toggle-group";
import type {
  OrigamiToolbarItem,
  OrigamiToolbarPopoverTrigger,
  OrigamiToolbarMenuTrigger,
  OrigamiToolbarToggle,
  OrigamiToolbarRadioGroup,
  OrigamiToolbarToggleGroupMultiple,
  OrigamiToolbarToggleGroupSingle,
} from "@loozo/origami-ui/toolbar";
import type { OrigamiMenuState, OrigamiMenuTriggerOptions } from "@loozo/origami-ui/menu";
import type {
  OrigamiRadioGroupOptions,
  OrigamiRadioGroupState,
} from "@loozo/origami-ui/radio-group";
import { OrigamiButtonOptions } from "@loozo/origami-ui/button";
import {
  OrigamiTooltip,
  OrigamiTooltipContent,
  OrigamiTooltipContentOptions,
  OrigamiTooltipContentState,
  OrigamiTooltipOptions,
  OrigamiTooltipState,
} from "@loozo/origami-ui/tooltip";
import {
  OrigamiField,
  OrigamiFieldControl,
  OrigamiFieldControlOptions,
  OrigamiFieldDescription,
  OrigamiFieldDescriptionOptions,
  OrigamiFieldError,
  OrigamiFieldErrorOptions,
  OrigamiFieldLabel,
  OrigamiFieldLabelOptions,
  OrigamiFieldState,
} from "@loozo/origami-ui/field";
import type { FormCheckboxControl, FormValueControl } from "@angular/forms/signals";
import {
  OrigamiCheckbox,
  OrigamiCheckboxOptions,
  OrigamiCheckboxState,
} from "@loozo/origami-ui/checkbox";
import type {
  OrigamiFileField,
  OrigamiFileFieldOptions,
  OrigamiFileFieldState,
} from "@loozo/origami-ui/file-field";
import type {
  OrigamiAvatar,
  OrigamiAvatarImage,
  OrigamiAvatarImageOptions,
  OrigamiAvatarState,
  OrigamiAvatarStatus,
} from "@loozo/origami-ui/avatar";
import type {
  OrigamiScrollArea,
  OrigamiScrollAreaOptions,
  OrigamiScrollAreaOrientation,
  OrigamiScrollAreaScrollbar,
  OrigamiScrollAreaScrollbarOptions,
  OrigamiScrollAreaState,
} from "@loozo/origami-ui/scroll-area";
import { OrigamiSwitch, OrigamiSwitchOptions, OrigamiSwitchState } from "@loozo/origami-ui/switch";

type ExpectNever<T extends never> = T;
export type NoRootValueExports = ExpectNever<keyof typeof OrigamiRoot>;

/** Compile-only. Never invoke negative checks or import this file into a runtime fixture. */
export function checkReadonlyState(
  collection: OrigamiCollectionState,
  accordion: OrigamiAccordionState,
  presence: OrigamiPresenceState,
  collapsible: OrigamiCollapsibleState,
  popover: OrigamiPopoverState,
): void {
  // @ts-expect-error Collection arrays are readonly.
  collection.items().push({ value: signal("new") });

  for (const item of collection.items()) {
    // @ts-expect-error Registered value observation is not writable.
    item.value.set("new");
  }

  // @ts-expect-error Accordion values are readonly arrays.
  accordion.itemValues().push("new");

  // @ts-expect-error Accordion disabled is not writable.
  accordion.disabled.set(true);

  // @ts-expect-error Presence phase is not writable.
  presence.phase.set("open");

  // @ts-expect-error Collapsible expanded is not writable.
  collapsible.expanded.set(true);

  // @ts-expect-error Collapsible disabled is not writable.
  collapsible.disabled.set(true);

  // @ts-expect-error Popover open is not writable.
  popover.open.set(true);

  // @ts-expect-error Popover disabled is not writable.
  popover.disabled.set(true);

  // @ts-expect-error Popover dismissible is not writable.
  popover.dismissible.set(true);
}

export function checkModeBoundaries(shared: OrigamiAccordionOptions): void {
  // @ts-expect-error Shared Options have no single/multiple value property.
  void shared.value;
  // @ts-expect-error Shared Options have no Single-specific property.
  void shared.collapsible;

  // @ts-expect-error Multiple Options do not gain Single's collapsible setting.
  const multipleCollapsible: OrigamiAccordionMultipleOptions["collapsible"] = signal(false);

  void multipleCollapsible;

  // @ts-expect-error Single value is a nullable string, not an array.
  const singleValue: OrigamiAccordionSingleOptions["value"] = signal<readonly string[]>([]);

  void singleValue;

  // @ts-expect-error Multiple value is an array, not a nullable string.
  const multipleValue: OrigamiAccordionMultipleOptions["value"] = signal<string | null>(null);

  void multipleValue;

  // @ts-expect-error Multiple ToggleGroup Options do not gain Single's deselectable setting.
  const multipleDeselectable: OrigamiToggleGroupMultipleOptions["deselectable"] = signal(false);

  void multipleDeselectable;

  // @ts-expect-error Single ToggleGroup value is a nullable string, not an array.
  const pressedValue: OrigamiToggleGroupSingleOptions["value"] = signal<readonly string[]>([]);

  void pressedValue;

  // @ts-expect-error RadioGroup value is a nullable string, not an array.
  const checkedValue: OrigamiRadioGroupOptions["value"] = signal<readonly string[]>([]);

  void checkedValue;

  // @ts-expect-error ID-only Content replacements lack the required placement properties.
  const content: OrigamiPopoverContentOptions = { id: signal("id-only") };

  void content;

  // @ts-expect-error Physical Floating UI placement is not the public logical side type.
  const side: OrigamiPopoverSide = "bottom";

  void side;
}

export function checkUtilitySignatures(token: ProviderToken<number>): void {
  const resolve: () => number = injectDeferred(token);
  const id: string = injectUniqueId("element-key");
  const value: string = injectUniqueValue("value-key");

  void resolve;
  void id;
  void value;
}

/** Toolbar groups are the standalone groups' Options and expose the same State. */
export function checkToolbarGroups(
  single: OrigamiToolbarToggleGroupSingle,
  multiple: OrigamiToolbarToggleGroupMultiple,
  radio: OrigamiToolbarRadioGroup,
): void {
  const singleOptions: OrigamiToggleGroupSingleOptions = single;
  const multipleOptions: OrigamiToggleGroupMultipleOptions = multiple;
  const radioOptions: OrigamiRadioGroupOptions = radio;
  const toggleGroupState: OrigamiToggleGroupState = single.state;
  const radioGroupState: OrigamiRadioGroupState = radio.state;

  void singleOptions;
  void multipleOptions;
  void radioOptions;
  void toggleGroupState;
  void radioGroupState;
}

/** Each composing directive exposes the State its composed primitive provides on the same element. */
export function checkComposedStates(
  accordionItem: OrigamiAccordionItem,
  accordionPanel: OrigamiAccordionPanel,
  collapsiblePanel: OrigamiCollapsiblePanel,
  toggleGroupItem: OrigamiToggleGroupItem,
): void {
  const itemOptions: OrigamiAccordionItemOptions = accordionItem;
  const itemState: OrigamiCollapsibleState = accordionItem.state;
  const accordionPanelState: OrigamiPresenceState = accordionPanel.state;
  const collapsiblePanelState: OrigamiPresenceState = collapsiblePanel.state;
  const toggleGroupItemState: OrigamiToggleState = toggleGroupItem.state;

  void itemOptions;
  void itemState;
  void accordionPanelState;
  void collapsiblePanelState;
  void toggleGroupItemState;
}

/**
 * The Toolbar's controls take their composed primitive's Options: an item is Button Options, a
 * Toolbar Toggle is a Toggle with its State, a Toolbar Popover Trigger is a Popover Trigger and
 * a Toolbar Menu Trigger is a Menu Trigger with its Menu's State.
 */
export function checkToolbarControls(
  item: OrigamiToolbarItem,
  toggle: OrigamiToolbarToggle,
  trigger: OrigamiToolbarPopoverTrigger,
  menuTrigger: OrigamiToolbarMenuTrigger,
): void {
  const itemOptions: OrigamiButtonOptions = item;
  const toggleOptions: OrigamiToggleOptions = toggle;
  const toggleState: OrigamiToggleState = toggle.state;
  const triggerOptions: OrigamiPopoverTriggerOptions = trigger;
  const menuTriggerOptions: OrigamiMenuTriggerOptions = menuTrigger;
  const menuTriggerState: OrigamiMenuState = menuTrigger.state;

  void itemOptions;
  void toggleOptions;
  void toggleState;
  void triggerOptions;
  void menuTriggerOptions;
  void menuTriggerState;
}

/** Tooltip's root and Content are their own Options and expose the State they provide. */
export function checkTooltipParts(root: OrigamiTooltip, content: OrigamiTooltipContent): void {
  const rootOptions: OrigamiTooltipOptions = root;
  const rootState: OrigamiTooltipState = root.state;
  const contentOptions: OrigamiTooltipContentOptions = content;
  const contentState: OrigamiTooltipContentState = content.state;

  void rootOptions;
  void rootState;
  void contentOptions;
  void contentState;
}

/** Field's root exposes the State it provides; each part is its own Options. */
export function checkFieldParts(
  root: OrigamiField,
  label: OrigamiFieldLabel,
  control: OrigamiFieldControl,
  description: OrigamiFieldDescription,
  error: OrigamiFieldError,
): void {
  const rootState: OrigamiFieldState = root.state;
  const labelOptions: OrigamiFieldLabelOptions = label;
  const controlOptions: OrigamiFieldControlOptions = control;
  const descriptionOptions: OrigamiFieldDescriptionOptions = description;
  const errorOptions: OrigamiFieldErrorOptions = error;

  void rootState;
  void labelOptions;
  void controlOptions;
  void descriptionOptions;
  void errorOptions;
}

/** Checkbox and Switch are their own Options, expose their State and are Signal Forms checkbox controls. */
export function checkBooleanControls(checkbox: OrigamiCheckbox, toggle: OrigamiSwitch): void {
  const checkboxState: OrigamiCheckboxState = checkbox.state;
  const checkboxOptions: OrigamiCheckboxOptions = checkbox;
  const checkboxControl: FormCheckboxControl = checkbox;
  const switchState: OrigamiSwitchState = toggle.state;
  const switchOptions: OrigamiSwitchOptions = toggle;
  const switchControl: FormCheckboxControl = toggle;

  void checkboxState;
  void checkboxOptions;
  void checkboxControl;
  void switchState;
  void switchOptions;
  void switchControl;
}

/** The file field root is its own Options, exposes its State and is a `File | null` value control. */
export function checkFileField(root: OrigamiFileField): void {
  const rootState: OrigamiFileFieldState = root.state;
  const rootOptions: OrigamiFileFieldOptions = root;
  const rootControl: FormValueControl<File | null> = root;
  const value: File | null = rootState.value();

  void rootOptions;
  void rootControl;
  void value;
}

/** The Avatar root exposes its State; the Image is its own Options, with a readonly normalized `src`. */
export function checkAvatar(root: OrigamiAvatar, image: OrigamiAvatarImage): void {
  const rootState: OrigamiAvatarState = root.state;
  const status: OrigamiAvatarStatus = rootState.status();
  const imageOptions: OrigamiAvatarImageOptions = image;
  const source: string | null = imageOptions.src();
  // @ts-expect-error the Image's src input is read through Angular, never written directly
  image.src.set(null);

  void status;
  void source;
}

/** The ScrollArea root and Scrollbar are their own Options; the root exposes readonly State. */
export function checkScrollArea(root: OrigamiScrollArea, scrollbar: OrigamiScrollAreaScrollbar): void {
  const rootOptions: OrigamiScrollAreaOptions = root;
  const hideDelay: number = rootOptions.hideDelay();
  const scrollbarOptions: OrigamiScrollAreaScrollbarOptions = scrollbar;
  const orientation: OrigamiScrollAreaOrientation = scrollbarOptions.orientation();
  const state: OrigamiScrollAreaState = root.state;
  const overflow: boolean = state.overflowX() || state.overflowY() || state.active();
  // @ts-expect-error the Scrollbar has no state
  void scrollbar.state;

  void hideDelay;
  void orientation;
  void overflow;
}
