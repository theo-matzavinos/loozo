import assert from "node:assert/strict";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { performCompilation } from "@angular/compiler-cli";

const directory = path.resolve(".scratch/consumer/.runtime/acceptance-types");

await mkdir(directory, { recursive: true });

const filename = path.join(directory, "public-types.ts");

await copyFile("acceptance/types.ts", filename);

const original = await readFile(filename, "utf8");
const options = {
  strict: true,
  noEmit: true,
  skipLibCheck: false,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.Preserve,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  experimentalDecorators: true,
  types: [],
};

function diagnostics(file) {
  const program = ts.createProgram([file], options);

  return ts
    .getPreEmitDiagnostics(program)
    .filter((item) => item.category === ts.DiagnosticCategory.Error);
}

function format(errors) {
  return ts.formatDiagnosticsWithColorAndContext(errors, {
    getCanonicalFileName: (name) => name,
    getCurrentDirectory: () => process.cwd(),
    getNewLine: () => "\n",
  });
}

// The marked file must compile cleanly: an unused `@ts-expect-error` is itself an error (2578).
// One more compilation with every marker unsuppressed then attributes each real error to the
// statement after its marker. Missing packages and broken surrounding code cannot pass.
async function verifyExpectedErrors(file, source) {
  const baseline = diagnostics(file);

  assert.equal(baseline.length, 0, format(baseline));

  const lines = source.split("\n");
  const markers = new Map();

  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].includes("@ts-expect-error")) {
      markers.set(index + 1, []);
    }
  }

  await writeFile(file, source.replaceAll("@ts-expect-error", "negative assertion"));

  const errors = diagnostics(file);

  await writeFile(file, source);

  for (const error of errors) {
    assert.ok(error.file && typeof error.start === "number", format([error]));
    assert.equal(error.file.fileName, file);

    const location = error.file.getLineAndCharacterOfPosition(error.start);
    const diagnosed = markers.get(location.line);

    assert.ok(
      diagnosed,
      `Error outside a marked statement at line ${location.line + 1}: ${format([error])}`,
    );
    assert.notEqual(error.code, 2307, "A missing package is not negative type proof");
    diagnosed.push({
      code: error.code,
      message: ts.flattenDiagnosticMessageText(error.messageText, "\n"),
      span: error.file.text.slice(error.start, error.start + error.length),
      column: location.character + 1,
    });
  }

  const evidence = [];

  for (const [statementLine, found] of markers) {
    assert.ok(found.length > 0, `Marker at line ${statementLine} suppresses no error of its own`);

    // A marker that names its code, `[TS2741]`, pins it: an unrelated error can't stand in.
    const pinned = lines[statementLine - 1].match(/\[TS(\d+)\]/);

    if (pinned) {
      const codes = found.map((diagnostic) => diagnostic.code);

      assert.ok(
        codes.includes(Number(pinned[1])),
        `Marker at line ${statementLine} expects TS${pinned[1]}, got ${codes.join(", ")}`,
      );
    }

    evidence.push({
      file,
      line: statementLine,
      assertion: lines[statementLine - 1].trim(),
      diagnostics: found,
    });
  }

  return evidence;
}

const negativeEvidence = await verifyExpectedErrors(filename, original);
const providerFile = path.join(directory, "provider-types.ts");
const providerSource = `
import { booleanAttribute, computed, input, model, output, signal, type Provider, type Signal, type WritableSignal } from '@angular/core';
import { injectDeferred } from '@loozo/origami-ui/utils';
import { OrigamiPresenceOptions } from '@loozo/origami-ui/presence';
import { OrigamiCollectionItemOptions } from '@loozo/origami-ui/collection';
import { OrigamiCollapsibleOptions, OrigamiCollapsibleTriggerOptions, OrigamiCollapsiblePanelOptions, type OrigamiCollapsibleHiding } from '@loozo/origami-ui/collapsible';
import { OrigamiAccordionOptions, OrigamiAccordionSingleOptions, OrigamiAccordionMultipleOptions, OrigamiAccordionItemOptions, OrigamiAccordionTriggerOptions, OrigamiAccordionPanelOptions } from '@loozo/origami-ui/accordion';
import { OrigamiPopoverOptions, OrigamiPopoverTriggerOptions, OrigamiPopoverAnchorOptions, OrigamiPopoverContentOptions, type OrigamiPopoverContentState } from '@loozo/origami-ui/popover';
import { OrigamiToggleOptions } from '@loozo/origami-ui/toggle';
import { OrigamiTabsOptions, OrigamiTabsTriggerOptions, OrigamiTabsPanelOptions, type OrigamiTabsOrientation, type OrigamiTabsActivation } from '@loozo/origami-ui/tabs';
import { OrigamiToggleGroupSingleOptions, OrigamiToggleGroupMultipleOptions, OrigamiToggleGroupItemOptions, type OrigamiToggleGroupOrientation } from '@loozo/origami-ui/toggle-group';
import { OrigamiToolbarOptions, type OrigamiToolbarOrientation } from '@loozo/origami-ui/toolbar';
import { OrigamiRadioGroupOptions, OrigamiRadioGroupItemOptions } from '@loozo/origami-ui/radio-group';
import { OrigamiButtonOptions } from '@loozo/origami-ui/button';
import { OrigamiTooltipOptions, OrigamiTooltipContentOptions, type OrigamiTooltipState, type OrigamiTooltipContentState, type OrigamiTooltipSide, type OrigamiTooltipAlign } from '@loozo/origami-ui/tooltip';
import * as tooltipEntry from '@loozo/origami-ui/tooltip';
import { OrigamiFieldLabelOptions, OrigamiFieldControlOptions, OrigamiFieldDescriptionOptions, OrigamiFieldErrorOptions, type OrigamiFieldState } from '@loozo/origami-ui/field';
import * as fieldEntry from '@loozo/origami-ui/field';
import { OrigamiCheckboxOptions, type OrigamiCheckboxState } from '@loozo/origami-ui/checkbox';
import { OrigamiSwitchOptions, type OrigamiSwitchState } from '@loozo/origami-ui/switch';
import { OrigamiDialogOptions, OrigamiAlertDialogOptions, OrigamiDialogTriggerOptions, OrigamiDialogContentOptions, OrigamiDialogTitleOptions, OrigamiDialogDescriptionOptions, OrigamiDialogCloseOptions, OrigamiDialogSwipeHandleOptions, type OrigamiDialogSwipeDirection, injectOrigamiDialogOpener, type OrigamiDialogState, type OrigamiDialogContentState, type OrigamiDialogBindings, type OrigamiDialogOpener, type OrigamiDialogRef } from '@loozo/origami-ui/dialog';
import { OrigamiSelectOptions, OrigamiSelectMultipleOptions, OrigamiSelectTriggerOptions, OrigamiSelectContentOptions, OrigamiSelectOptionOptions, type OrigamiSelectState, type OrigamiSelectMultipleState, type OrigamiSelectOptionState, type OrigamiSelectOptionRecord } from '@loozo/origami-ui/select';
import { OrigamiCalendarOptions, OrigamiCalendarMultipleOptions, OrigamiCalendarRangeOptions, OrigamiMonthCalendarOptions, OrigamiCalendarCellOptions, OrigamiCalendarHeadingOptions, type OrigamiMonthCalendarState, type OrigamiCalendarPeriodRecord, type OrigamiCalendarState, type OrigamiCalendarMultipleState, type OrigamiCalendarRangeState, type OrigamiCalendarDayRecord, type OrigamiDateRange } from '@loozo/origami-ui/calendar';
import { OrigamiDateFieldOptions, OrigamiDateFieldSegmentOptions, OrigamiTimeFieldOptions, OrigamiDateTimeFieldOptions, type OrigamiDateFieldState, type OrigamiDateFieldPart, type OrigamiDateFieldSegmentType } from '@loozo/origami-ui/date-field';
import { OrigamiDatePickerOptions, OrigamiDatePickerTriggerOptions, OrigamiDatePickerContentOptions, OrigamiDatePickerMultipleOptions, OrigamiDatePickerRangeOptions, OrigamiMonthPickerOptions, type OrigamiDatePickerState, type OrigamiDatePickerMultipleState, type OrigamiDatePickerRangeState, type OrigamiMonthPickerState, OrigamiDateTimePickerOptions, type OrigamiDateTimePickerState } from '@loozo/origami-ui/date-picker';
import { OrigamiMenuOptions, OrigamiMenuTriggerOptions, OrigamiMenuContentOptions, OrigamiMenuItemOptions, OrigamiMenuCheckboxItemOptions, OrigamiMenuRadioGroupOptions, OrigamiMenuRadioItemOptions, OrigamiMenuLinkOptions, OrigamiMenuGroupLabelOptions, OrigamiMenuSubOptions, OrigamiMenuSubTriggerOptions, type OrigamiMenuState, type OrigamiMenuItemState, type OrigamiMenuCheckboxItemState, type OrigamiMenuRadioItemState } from '@loozo/origami-ui/menu';
import { OrigamiComboboxOptions, OrigamiComboboxMultipleOptions, OrigamiComboboxInputOptions, OrigamiComboboxTriggerOptions, OrigamiComboboxContentOptions, OrigamiComboboxOptionOptions, OrigamiComboboxChipOptions, type OrigamiComboboxState, type OrigamiComboboxMultipleState, type OrigamiComboboxOptionState } from '@loozo/origami-ui/combobox';
import { OrigamiToaster, OrigamiToastRegionOptions, OrigamiToastOptions, OrigamiToastCloseOptions, type OrigamiToastRegionState, type OrigamiToastState, type OrigamiToastRecord } from '@loozo/origami-ui/toast';
import { OrigamiSliderOptions, OrigamiSliderMultipleOptions, type OrigamiSliderState, type OrigamiSliderMultipleState, type OrigamiSliderOrientation } from '@loozo/origami-ui/slider';
import { OrigamiNumberFieldOptions, type OrigamiNumberFieldState } from '@loozo/origami-ui/number-field';
import { OrigamiOtpFieldOptions, type OrigamiOtpFieldState, type OrigamiOtpFieldCell } from '@loozo/origami-ui/otp-field';
import { OrigamiFileFieldOptions, type OrigamiFileFieldState } from '@loozo/origami-ui/file-field';
import { OrigamiProgressOptions, type OrigamiProgressState } from '@loozo/origami-ui/progress';
import { OrigamiAvatarImageOptions, type OrigamiAvatarState, type OrigamiAvatarStatus } from '@loozo/origami-ui/avatar';
import { OrigamiScrollAreaOptions, OrigamiScrollAreaScrollbarOptions, type OrigamiScrollAreaState, type OrigamiScrollAreaOrientation } from '@loozo/origami-ui/scroll-area';
import { OrigamiMeterOptions, type OrigamiMeterState } from '@loozo/origami-ui/meter';
import { OrigamiPaginationOptions, OrigamiPaginationItemOptions, type OrigamiPaginationState, type OrigamiPaginationRecord } from '@loozo/origami-ui/pagination';
import { OrigamiTocLinkOptions, type OrigamiTocState } from '@loozo/origami-ui/toc';
import * as tocEntry from '@loozo/origami-ui/toc';
import { OrigamiSortOptions, OrigamiSortHeaderOptions, type OrigamiSortState, type OrigamiSortHeaderState, type OrigamiSortDescriptor, type OrigamiSortDirection } from '@loozo/origami-ui/sort';
import { OrigamiPasswordFieldOptions, type OrigamiPasswordFieldState } from '@loozo/origami-ui/password-field';
import { OrigamiRatingOptions, OrigamiRatingItemOptions, type OrigamiRatingState } from '@loozo/origami-ui/rating';
import { OrigamiSplitterOptions, OrigamiSplitterPanelOptions, OrigamiSplitterHandleOptions, type OrigamiSplitterState, type OrigamiSplitterPanelState, type OrigamiSplitterLayout, type OrigamiSplitterOrientation, type OrigamiSplitterHandlePrimary } from '@loozo/origami-ui/splitter';
import { OrigamiReorderListOptions, OrigamiReorderItemOptions, OrigamiReorderMoveOptions, type OrigamiReorderDirection, type OrigamiReorderListState, type OrigamiReorderMessages, type OrigamiReorderMessageEvent, type OrigamiReorderCancelEvent } from '@loozo/origami-ui/reorder';
import { OrigamiHoverCardOptions, OrigamiHoverCardContentOptions, type OrigamiHoverCardState, type OrigamiHoverCardContentState, type OrigamiHoverCardSide, type OrigamiHoverCardAlign } from '@loozo/origami-ui/hover-card';
import { OrigamiTreeSingleOptions, OrigamiTreeMultipleOptions, OrigamiTreeItemOptions, type OrigamiTreeState, type OrigamiTreeItemState } from '@loozo/origami-ui/tree';
import { OrigamiAutocompleteOptions, OrigamiAutocompleteInputOptions, OrigamiAutocompleteContentOptions, OrigamiAutocompleteItemOptions, type OrigamiAutocompleteState, type OrigamiAutocompleteItemState } from '@loozo/origami-ui/autocomplete';
import { OrigamiNavigationMenuOptions, OrigamiNavigationMenuItemOptions, OrigamiNavigationMenuTriggerOptions, OrigamiNavigationMenuPanelOptions, type OrigamiNavigationMenuState } from '@loozo/origami-ui/navigation-menu';
import { OrigamiColor, OrigamiColorAreaOptions, OrigamiColorAreaSliderOptions, OrigamiColorFieldInputOptions, OrigamiColorFieldOptions, OrigamiColorPickerOptions, OrigamiColorSliderOptions, OrigamiColorSwatchGroupOptions, OrigamiColorSwatchItemOptions, OrigamiColorSwatchOptions, type OrigamiColorAreaState, type OrigamiColorFieldState, type OrigamiColorFormat, type OrigamiColorSwatchGroupState, type OrigamiColorChannel, type OrigamiColorPickerState, type OrigamiColorSliderState, type OrigamiColorSpace, type OrigamiColorValueText } from '@loozo/origami-ui/color';
import { OrigamiCarouselOptions, OrigamiCarouselSlideOptions, OrigamiCarouselPickerItemOptions, type OrigamiCarouselState } from '@loozo/origami-ui/carousel';
import type { Observable } from 'rxjs';
import { OrigamiQueryFieldOptions, OrigamiQueryFieldInputOptions, OrigamiQueryFieldContentOptions, OrigamiQueryFieldSuggestionOptions, type OrigamiQueryFieldState, type OrigamiQueryAnalysis, type OrigamiQuerySuggestion, type OrigamiQuerySegment, type OrigamiQueryToken, type OrigamiQueryRange } from '@loozo/origami-ui/query-field';
import type { OrigamiPopoverSide, OrigamiPopoverAlign } from '@loozo/origami-ui/popover';
import { OrigamiStepperOptions, OrigamiStepperStepOptions, OrigamiStepperTriggerOptions, type OrigamiStepperState, type OrigamiStepperStepState } from '@loozo/origami-ui/stepper';
import { OrigamiFieldsetOptions, OrigamiFieldsetLegendOptions, OrigamiFieldsetDescriptionOptions, OrigamiFieldsetErrorOptions, type OrigamiFieldsetState } from '@loozo/origami-ui/fieldset';
import { OrigamiCheckboxGroupOptions, OrigamiCheckboxGroupItemOptions, OrigamiCheckboxGroupParentOptions, type OrigamiCheckboxGroupState } from '@loozo/origami-ui/checkbox-group';
import type { ValidationError } from '@angular/forms/signals';
import { form, type FieldTree } from '@angular/forms/signals';
declare const contentState: OrigamiPopoverContentState;
// @ts-expect-error Content State has no public Presence phase alias
void contentState.phase;
// Positive: Presence requires only readonly observation, not writable capability.
OrigamiPresenceOptions.provideFactory(() => ({present: computed(() => false)}));
// @ts-expect-error Presence observation must be boolean
OrigamiPresenceOptions.provideFactory(() => ({present: signal('wrong')}));
// @ts-expect-error collection value must be a string signal
OrigamiCollectionItemOptions.provideFactory(() => ({value: signal(1)}));
// @ts-expect-error Collapsible expanded must be writable
OrigamiCollapsibleOptions.provideFactory(() => ({expanded: computed(() => false), disabled: signal(false), hiding: signal('hidden' as const)}));
// @ts-expect-error Trigger requires a typed string id
OrigamiCollapsibleTriggerOptions.provideFactory(() => ({id: signal(1), disabled: signal(false), focusableWhenDisabled: signal(false)}));
// @ts-expect-error a Collapsible Trigger factory must supply disabled and focusableWhenDisabled
OrigamiCollapsibleTriggerOptions.provideFactory(() => ({id: signal('trigger')}));
// @ts-expect-error Collapsible Trigger focusableWhenDisabled must be a boolean signal
OrigamiCollapsibleTriggerOptions.provideFactory(() => ({id: signal('trigger'), disabled: signal(false), focusableWhenDisabled: signal('yes')}));
// Positive: Panel Options are id-only; domain roles remain consumer markup.
OrigamiCollapsiblePanelOptions.provideFactory(() => ({id: signal('valid-id-only')}));
// @ts-expect-error Panel id must be a string signal
OrigamiCollapsiblePanelOptions.provideFactory(() => ({id: signal(1)}));
// @ts-expect-error shared Accordion requires a boolean disabled signal
OrigamiAccordionOptions.provideFactory(() => ({disabled: signal('wrong')}));
// @ts-expect-error Single root value cannot be an array
OrigamiAccordionSingleOptions.provideFactory(() => ({value: signal<readonly string[]>([]), disabled: signal(false), collapsible: signal(true)}));
// @ts-expect-error Multiple root value cannot be a string
OrigamiAccordionMultipleOptions.provideFactory(() => ({value: signal('one'), disabled: signal(false)}));
// @ts-expect-error an Accordion Item factory must supply hiding
OrigamiAccordionItemOptions.provideFactory(() => ({value: signal('billing'), disabled: signal(false)}));
// @ts-expect-error Accordion Item value must be a string signal
OrigamiAccordionItemOptions.provideFactory(() => ({value: signal(1), disabled: signal(false), hiding: signal<OrigamiCollapsibleHiding>('hidden')}));
// @ts-expect-error Accordion Item hiding is hidden or until-found
OrigamiAccordionItemOptions.provideFactory(() => ({value: signal('billing'), disabled: signal(false), hiding: signal('collapsed')}));
// @ts-expect-error Accordion Trigger id remains a typed signal
OrigamiAccordionTriggerOptions.provideFactory(() => ({id: signal(1), focusableWhenDisabled: signal(false)}));
// @ts-expect-error an Accordion Trigger factory must supply focusableWhenDisabled
OrigamiAccordionTriggerOptions.provideFactory(() => ({id: signal('trigger')}));
// Positive: Accordion Panel also has id-only Options.
OrigamiAccordionPanelOptions.provideFactory(() => ({id: signal('valid-id-only')}));
// @ts-expect-error Accordion Panel id must be a string signal
OrigamiAccordionPanelOptions.provideFactory(() => ({id: signal(1)}));
// @ts-expect-error Popover writable open cannot be a readonly computation
OrigamiPopoverOptions.provideFactory(() => ({open: computed(() => false), disabled: signal(false), dismissible: signal(true)}));
// @ts-expect-error Popover Trigger id remains a typed signal
OrigamiPopoverTriggerOptions.provideFactory(() => ({id: signal(1), disabled: signal(false), focusableWhenDisabled: signal(false)}));
// @ts-expect-error a Popover Trigger factory must supply disabled
OrigamiPopoverTriggerOptions.provideFactory(() => ({id: signal('trigger'), focusableWhenDisabled: signal(false)}));
// @ts-expect-error a Popover Trigger factory must supply focusableWhenDisabled
OrigamiPopoverTriggerOptions.provideFactory(() => ({id: signal('trigger'), disabled: signal(false)}));
// @ts-expect-error Anchor id remains a typed signal
OrigamiPopoverAnchorOptions.provideFactory(() => ({id: signal(1)}));
// @ts-expect-error Content requires the complete four-field signal shape
OrigamiPopoverContentOptions.provideFactory(() => ({id: signal('only-id')}));
class WrongExistingTrigger { readonly id = signal(1); readonly disabled = signal(false); readonly focusableWhenDisabled = signal(false); }
// @ts-expect-error provideExisting checks the compatible forward-referenced class
OrigamiPopoverTriggerOptions.provideExisting(() => WrongExistingTrigger);
// @ts-expect-error a Collapsible factory must supply every root field
OrigamiCollapsibleOptions.provideFactory(() => ({expanded: signal(true)}));
// @ts-expect-error missing Trigger identity cannot be repaired by lower defaults
OrigamiCollapsibleTriggerOptions.provideFactory(() => ({}));
// @ts-expect-error missing Panel identity cannot be repaired by lower defaults
OrigamiCollapsiblePanelOptions.provideFactory(() => ({}));
// @ts-expect-error a Single factory must supply collapsible
OrigamiAccordionSingleOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false)}));
// @ts-expect-error Popover open must be a boolean signal
OrigamiPopoverOptions.provideFactory(() => ({open: signal('wrong'), disabled: signal(false), dismissible: signal(true)}));
// @ts-expect-error Toggle checked must be writable
OrigamiToggleOptions.provideFactory(() => ({checked: computed(() => false), disabled: signal(false), focusableWhenDisabled: signal(false), id: signal('bold')}));
// @ts-expect-error Toggle checked must be a boolean signal
OrigamiToggleOptions.provideFactory(() => ({checked: signal('pressed'), disabled: signal(false), focusableWhenDisabled: signal(false), id: signal('bold')}));
// @ts-expect-error a Toggle factory must supply disabled
OrigamiToggleOptions.provideFactory(() => ({checked: signal(false), focusableWhenDisabled: signal(false), id: signal('bold')}));
// @ts-expect-error a Toggle factory must supply focusableWhenDisabled
OrigamiToggleOptions.provideFactory(() => ({checked: signal(false), disabled: signal(false), id: signal('bold')}));
// @ts-expect-error a Toggle factory must supply id
OrigamiToggleOptions.provideFactory(() => ({checked: signal(false), disabled: signal(false), focusableWhenDisabled: signal(false)}));
// @ts-expect-error Toggle Options have no pressed alias
OrigamiToggleOptions.provideFactory(() => ({pressed: signal(false), disabled: signal(false), focusableWhenDisabled: signal(false), id: signal('bold')}));
// @ts-expect-error Tabs value must be writable
OrigamiTabsOptions.provideFactory(() => ({value: computed<string | null>(() => null), disabled: signal(false), orientation: signal<OrigamiTabsOrientation>('horizontal'), activation: signal<OrigamiTabsActivation>('automatic')}));
// @ts-expect-error Tabs orientation is horizontal or vertical
OrigamiTabsOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false), orientation: signal('diagonal'), activation: signal<OrigamiTabsActivation>('automatic')}));
// @ts-expect-error a Tabs factory must supply activation
OrigamiTabsOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false), orientation: signal<OrigamiTabsOrientation>('horizontal')}));
// @ts-expect-error a Tabs Trigger factory must supply disabled
OrigamiTabsTriggerOptions.provideFactory(() => ({value: signal('billing'), id: signal('billing-tab'), focusableWhenDisabled: signal(false)}));
// @ts-expect-error a Tabs Trigger factory must supply focusableWhenDisabled
OrigamiTabsTriggerOptions.provideFactory(() => ({value: signal('billing'), id: signal('billing-tab'), disabled: signal(false)}));
// @ts-expect-error a Tabs Panel factory must supply value
OrigamiTabsPanelOptions.provideFactory(() => ({id: signal('billing-panel')}));
// @ts-expect-error ToggleGroup Single value must be writable
OrigamiToggleGroupSingleOptions.provideFactory(() => ({value: computed<string | null>(() => null), disabled: signal(false), orientation: signal<OrigamiToggleGroupOrientation>('horizontal'), deselectable: signal(false)}));
// @ts-expect-error ToggleGroup orientation is horizontal or vertical
OrigamiToggleGroupSingleOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false), orientation: signal('diagonal'), deselectable: signal(false)}));
// @ts-expect-error a ToggleGroup Single factory must supply deselectable
OrigamiToggleGroupSingleOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false), orientation: signal<OrigamiToggleGroupOrientation>('horizontal')}));
// @ts-expect-error ToggleGroup Multiple value must be writable
OrigamiToggleGroupMultipleOptions.provideFactory(() => ({value: computed<readonly string[]>(() => []), disabled: signal(false), orientation: signal<OrigamiToggleGroupOrientation>('horizontal')}));
// @ts-expect-error a ToggleGroup Item factory must supply disabled
OrigamiToggleGroupItemOptions.provideFactory(() => ({value: signal('bold'), focusableWhenDisabled: signal(false), id: signal('bold')}));
// @ts-expect-error a ToggleGroup Item factory must supply focusableWhenDisabled
OrigamiToggleGroupItemOptions.provideFactory(() => ({value: signal('bold'), disabled: signal(false), id: signal('bold')}));
// @ts-expect-error a ToggleGroup Item factory must supply id
OrigamiToggleGroupItemOptions.provideFactory(() => ({value: signal('bold'), disabled: signal(false), focusableWhenDisabled: signal(false)}));
// @ts-expect-error Toolbar orientation is horizontal or vertical
OrigamiToolbarOptions.provideFactory(() => ({orientation: signal('diagonal')}));
// @ts-expect-error a Button factory must supply disabled
OrigamiButtonOptions.provideFactory(() => ({focusableWhenDisabled: signal(false)}));
// @ts-expect-error a Button factory must supply focusableWhenDisabled
OrigamiButtonOptions.provideFactory(() => ({disabled: signal(false)}));
// @ts-expect-error Button disabled must be a boolean signal
OrigamiButtonOptions.provideFactory(() => ({disabled: signal('no'), focusableWhenDisabled: signal(false)}));
// @ts-expect-error Tooltip open must be writable
OrigamiTooltipOptions.provideFactory(() => ({open: computed(() => false), disabled: signal(false), openDelay: signal(600)}));
// @ts-expect-error a Tooltip root factory must supply openDelay
OrigamiTooltipOptions.provideFactory(() => ({open: signal(false), disabled: signal(false)}));
// @ts-expect-error Tooltip openDelay must be a number signal
OrigamiTooltipOptions.provideFactory(() => ({open: signal(false), disabled: signal(false), openDelay: signal('600')}));
// @ts-expect-error Tooltip Content requires the complete four-field signal shape
OrigamiTooltipContentOptions.provideFactory(() => ({id: signal('hint'), side: signal<OrigamiTooltipSide>('block-start'), align: signal<OrigamiTooltipAlign>('center')}));
// @ts-expect-error Tooltip Content side is a logical side
OrigamiTooltipContentOptions.provideFactory(() => ({id: signal('hint'), side: signal('top'), align: signal<OrigamiTooltipAlign>('center'), gap: signal(0)}));
// @ts-expect-error the Tooltip Trigger has no inputs, so no Options token
void tooltipEntry.OrigamiTooltipTriggerOptions;
declare const tooltipState: OrigamiTooltipState;
declare const tooltipContentState: OrigamiTooltipContentState;
// @ts-expect-error Tooltip State open is readonly
tooltipState.open.set(true);
// @ts-expect-error Tooltip State disabled is readonly
tooltipState.disabled.set(true);
// @ts-expect-error Tooltip Content State open is readonly
tooltipContentState.open.set(false);
// @ts-expect-error Tooltip Content State has no public Presence phase alias
void tooltipContentState.phase;
declare const fieldState: OrigamiFieldState;
// @ts-expect-error Field State errorsShown is readonly
fieldState.errorsShown.set(true);
// @ts-expect-error Field State invalid is readonly
fieldState.invalid.set(true);
// @ts-expect-error Field State errors is a readonly array
fieldState.errors().push({kind: 'required'});
// @ts-expect-error Field State has no readonly signal
void fieldState.readonly;
// @ts-expect-error the Field root has no inputs, so no Options token
void fieldEntry.OrigamiFieldOptions;
// @ts-expect-error a Field Label id must be a string signal
OrigamiFieldLabelOptions.provideFactory(() => ({id: signal(1)}));
// @ts-expect-error a Field Control factory must supply id
OrigamiFieldControlOptions.provideFactory(() => ({}));
// @ts-expect-error Checkbox checked must be writable
OrigamiCheckboxOptions.provideFactory(() => ({checked: computed(() => false), mixed: signal(false), disabled: signal(false), focusableWhenDisabled: signal(false), id: signal('terms')}));
// @ts-expect-error a Checkbox factory must supply id
OrigamiCheckboxOptions.provideFactory(() => ({checked: signal(false), mixed: signal(false), disabled: signal(false), focusableWhenDisabled: signal(false)}));
// @ts-expect-error Checkbox mixed must be writable
OrigamiCheckboxOptions.provideFactory(() => ({checked: signal(false), mixed: computed(() => false), disabled: signal(false), focusableWhenDisabled: signal(false), id: signal('terms')}));
// @ts-expect-error a Checkbox factory must supply mixed
OrigamiCheckboxOptions.provideFactory(() => ({checked: signal(false), disabled: signal(false), focusableWhenDisabled: signal(false), id: signal('terms')}));
// @ts-expect-error Switch checked must be a boolean signal
OrigamiSwitchOptions.provideFactory(() => ({checked: signal('on'), disabled: signal(false), focusableWhenDisabled: signal(false), id: signal('notify')}));
// @ts-expect-error a Switch factory must supply focusableWhenDisabled
OrigamiSwitchOptions.provideFactory(() => ({checked: signal(false), disabled: signal(false), id: signal('notify')}));
declare const checkboxState: OrigamiCheckboxState;
// @ts-expect-error Checkbox State checked is readonly
checkboxState.checked.set(true);
// @ts-expect-error Checkbox State has no form state
void checkboxState.invalid;
declare const switchState: OrigamiSwitchState;
// @ts-expect-error Switch State disabled is readonly
switchState.disabled.set(true);
// @ts-expect-error Switch State has no touch event
void switchState.touch;
// @ts-expect-error Dialog open must be writable
OrigamiDialogOptions.provideFactory(() => ({open: computed(() => false), dismissible: signal(true)}));
// @ts-expect-error a Dialog factory must supply dismissible
OrigamiDialogOptions.provideFactory(() => ({open: signal(false)}));
// @ts-expect-error AlertDialog open must be writable
OrigamiAlertDialogOptions.provideFactory(() => ({open: computed(() => false), dismissible: signal(true)}));
// @ts-expect-error an AlertDialog factory must supply dismissible
OrigamiAlertDialogOptions.provideFactory(() => ({open: signal(false)}));
// @ts-expect-error Dialog Content returnFocus is an element or null
OrigamiDialogContentOptions.provideFactory(() => ({id: signal('filters'), returnFocus: signal('trigger')}));
// @ts-expect-error a Dialog Content factory must supply returnFocus
OrigamiDialogContentOptions.provideFactory(() => ({id: signal('filters')}));
// @ts-expect-error a Dialog Close factory must supply focusableWhenDisabled
OrigamiDialogCloseOptions.provideFactory(() => ({disabled: signal(false)}));
// @ts-expect-error [TS2322] a Swipe handle direction is one of its six values
OrigamiDialogSwipeHandleOptions.provideFactory(() => ({direction: signal('north')}));
type OpenedCriteria = { query: string };
class OpenedDialog {
  readonly criteria = input.required<OpenedCriteria>();
  readonly limit = input(10);
  readonly dense = input(false, { transform: booleanAttribute });
  readonly page = model(0);
  readonly size = input.required<number>({ alias: 'pageSize' });
  readonly search = output<OpenedCriteria>();
  readonly cleared = output<void>();
  readonly plain = 5;
  readonly derived = signal(1);
}
export const openedBindings: OrigamiDialogBindings<OpenedDialog> = { criteria: () => ({query: ''}), limit: signal(3), dense: () => 'true', page: signal(1), size: () => 25, search: (criteria) => void criteria.query.toUpperCase(), cleared: () => undefined };
export const oneWayPage: OrigamiDialogBindings<OpenedDialog> = { page: () => 3 };
export const requiredLeftOut: OrigamiDialogBindings<OpenedDialog> = {};
export function openOpened(): OrigamiDialogRef { return injectOrigamiDialogOpener(OpenedDialog).open({ criteria: () => ({query: 'INV-1'}), size: () => 25 }); }
export async function awaitOpened(ref: OrigamiDialogRef): Promise<void> { ref.close(); const done: Promise<void> = ref.closed; await done; }
declare const openedOpener: OrigamiDialogOpener<OpenedDialog>;
// @ts-expect-error a bound input's getter returns the input's type
export const wrongInputValue: OrigamiDialogBindings<OpenedDialog> = { criteria: () => 42 };
// @ts-expect-error a model's writable signal has the model's type
export const wrongModelSignal: OrigamiDialogBindings<OpenedDialog> = { page: signal('first') };
// @ts-expect-error an output listener takes the output's payload type
export const wrongPayload: OrigamiDialogBindings<OpenedDialog> = { search: (criteria: number) => void criteria };
// @ts-expect-error a plain field is not bindable
export const plainNotBindable: OrigamiDialogBindings<OpenedDialog> = { plain: () => 5 };
// @ts-expect-error a plain signal is not an input
export const signalNotBindable: OrigamiDialogBindings<OpenedDialog> = { derived: () => 1 };
// @ts-expect-error an aliased input binds by property name, not by alias
export const aliasNotKey: OrigamiDialogBindings<OpenedDialog> = { pageSize: () => 25 };
// @ts-expect-error open() checks the record against the component
openedOpener.open({ limit: () => 'ten' });
declare const openedRef: OrigamiDialogRef;
// @ts-expect-error closed is readonly
openedRef.closed = Promise.resolve();
declare const dialogState: OrigamiDialogState;
// @ts-expect-error Dialog State open is readonly
dialogState.open.set(true);
declare const dialogContentState: OrigamiDialogContentState;
// @ts-expect-error Dialog Content State has no public Presence phase alias
void dialogContentState.phase;
// @ts-expect-error Select value must be writable
OrigamiSelectOptions.provideFactory(() => ({value: computed<number | null>(() => null), open: signal(false), disabled: signal(false)}));
// @ts-expect-error Select value is a nullable string, number or boolean
OrigamiSelectOptions.provideFactory(() => ({value: signal<{id: number} | null>(null), open: signal(false), disabled: signal(false)}));
// @ts-expect-error a Select factory must supply open
OrigamiSelectOptions.provideFactory(() => ({value: signal<number | null>(null), disabled: signal(false)}));
// @ts-expect-error a Select Option factory must supply label
OrigamiSelectOptionOptions.provideFactory(() => ({value: signal(1), disabled: signal(false), id: signal('one')}));
// @ts-expect-error a Select Content factory must supply gap
OrigamiSelectContentOptions.provideFactory(() => ({id: signal('list'), side: signal<OrigamiPopoverSide>('block-end'), align: signal<OrigamiPopoverAlign>('start')}));
declare const selectState: OrigamiSelectState<number>;
// @ts-expect-error Select State value is readonly
selectState.value.set(1);
// @ts-expect-error a number Select's value isn't a string
const selectString: string | null = selectState.value();
void selectString;
const selectRecord: OrigamiSelectOptionRecord<number> | null = selectState.selectedOption();
// @ts-expect-error a number Select's record value isn't a string
const selectRecordValue: string | undefined = selectRecord?.value;
void selectRecordValue;
// @ts-expect-error multiple Select value must be writable
OrigamiSelectMultipleOptions.provideFactory(() => ({value: computed<readonly number[]>(() => []), open: signal(false), disabled: signal(false)}));
// @ts-expect-error multiple Select value is an array, not a nullable value
OrigamiSelectMultipleOptions.provideFactory(() => ({value: signal<number | null>(null), open: signal(false), disabled: signal(false)}));
// @ts-expect-error multiple Select values are strings, numbers or booleans
OrigamiSelectMultipleOptions.provideFactory(() => ({value: signal<readonly {id: number}[]>([]), open: signal(false), disabled: signal(false)}));
// @ts-expect-error a multiple Select factory must supply open
OrigamiSelectMultipleOptions.provideFactory(() => ({value: signal<readonly number[]>([]), disabled: signal(false)}));
declare const selectMultipleState: OrigamiSelectMultipleState<number>;
// @ts-expect-error multiple Select State value is readonly
selectMultipleState.value.set([1]);
// @ts-expect-error a number multiple Select's values aren't strings
const selectStrings: readonly string[] = selectMultipleState.value();
void selectStrings;
const selectRecords: readonly OrigamiSelectOptionRecord<number>[] = selectMultipleState.selectedOptions();
// @ts-expect-error a number multiple Select's record values aren't strings
const selectRecordStrings: readonly OrigamiSelectOptionRecord<string>[] = selectMultipleState.selectedOptions();
void selectRecords;
void selectRecordStrings;
declare const selectOptionState: OrigamiSelectOptionState;
// @ts-expect-error Select Option State is readonly
selectOptionState.selected.set(true);
// @ts-expect-error Combobox value is a nullable string, number or boolean
OrigamiComboboxOptions.provideFactory(() => ({value: signal<{id: number} | null>(null), query: signal(''), open: signal(false), disabled: signal(false)}));
// @ts-expect-error a Combobox factory must supply query
OrigamiComboboxOptions.provideFactory(() => ({value: signal<number | null>(null), open: signal(false), disabled: signal(false)}));
// @ts-expect-error Combobox query must be writable
OrigamiComboboxOptions.provideFactory(() => ({value: signal<number | null>(null), query: computed(() => ''), open: signal(false), disabled: signal(false)}));
// @ts-expect-error a Combobox Option factory must supply label
OrigamiComboboxOptionOptions.provideFactory(() => ({value: signal(1), disabled: signal(false), id: signal('one')}));
// @ts-expect-error a Combobox Content factory must supply gap
OrigamiComboboxContentOptions.provideFactory(() => ({id: signal('list'), side: signal<OrigamiPopoverSide>('block-end'), align: signal<OrigamiPopoverAlign>('start')}));
// @ts-expect-error a Combobox input ID is a string
OrigamiComboboxInputOptions.provideFactory(() => ({id: signal(1)}));
// @ts-expect-error a Combobox Trigger factory must supply id
OrigamiComboboxTriggerOptions.provideFactory(() => ({}));
declare const comboboxState: OrigamiComboboxState<number>;
// @ts-expect-error Combobox State value is readonly
comboboxState.value.set(1);
// @ts-expect-error Combobox State query is readonly
comboboxState.query.set('');
// @ts-expect-error a number Combobox's value isn't a string
const comboboxString: string | null = comboboxState.value();
void comboboxString;
// @ts-expect-error Combobox State has no selectedOption
void comboboxState.selectedOption;
declare const comboboxOptionState: OrigamiComboboxOptionState;
// @ts-expect-error Combobox Option State is readonly
comboboxOptionState.active.set(true);
// @ts-expect-error multiple Combobox value must be writable [TS2739]
OrigamiComboboxMultipleOptions.provideFactory(() => ({value: computed<readonly number[]>(() => []), query: signal(''), open: signal(false), disabled: signal(false)}));
// @ts-expect-error multiple Combobox value is an array, not a nullable value [TS2322]
OrigamiComboboxMultipleOptions.provideFactory(() => ({value: signal<number | null>(null), query: signal(''), open: signal(false), disabled: signal(false)}));
// @ts-expect-error multiple Combobox values are strings, numbers or booleans [TS2322]
OrigamiComboboxMultipleOptions.provideFactory(() => ({value: signal<readonly {id: number}[]>([]), query: signal(''), open: signal(false), disabled: signal(false)}));
// @ts-expect-error a multiple Combobox factory must supply query [TS2741]
OrigamiComboboxMultipleOptions.provideFactory(() => ({value: signal<readonly number[]>([]), open: signal(false), disabled: signal(false)}));
// @ts-expect-error a Combobox Chip value is a string, number or boolean [TS2322]
OrigamiComboboxChipOptions.provideFactory(() => ({value: signal({id: 1})}));
declare const comboboxMultipleState: OrigamiComboboxMultipleState<number>;
// @ts-expect-error multiple Combobox State value is readonly [TS2339]
comboboxMultipleState.value.set([1]);
// @ts-expect-error a number multiple Combobox's values aren't strings [TS2322]
const comboboxStrings: readonly string[] = comboboxMultipleState.value();
void comboboxStrings;
// @ts-expect-error multiple Combobox State has no selectedOptions [TS2339]
void comboboxMultipleState.selectedOptions;
interface TypedToast { title: string; kind: 'success' | 'error' }
class TypedToasts extends OrigamiToaster<TypedToast> {}
declare const typedToasts: TypedToasts;
const toastId: string = typedToasts.add({title: 'Saved', kind: 'success'}, {duration: Infinity});
typedToasts.close(toastId);
const replacedId: string = typedToasts.add({title: 'Saved', kind: 'success'}, {id: 'app-update', duration: Infinity});
typedToasts.close(replacedId);
// @ts-expect-error a toast's data is the toaster's T: 'sucess' isn't a kind
typedToasts.add({title: 'Saved', kind: 'sucess'});
// @ts-expect-error add's options are an id and timing only
typedToasts.add({title: 'Saved', kind: 'success'}, {title: 'Saved'});
// @ts-expect-error a toast id is a string
typedToasts.add({title: 'Saved', kind: 'success'}, {id: 1});
// @ts-expect-error the abstract toaster isn't a service on its own: it can't be constructed
new OrigamiToaster<TypedToast>();
// @ts-expect-error OrigamiToaster has no default T: a subclass must name it
abstract class UntypedToasts extends OrigamiToaster {}
declare const toastRegionState: OrigamiToastRegionState<TypedToast>;
const toastRecords: readonly OrigamiToastRecord<TypedToast>[] = toastRegionState.toasts();
// @ts-expect-error a record's data has the toaster's fields only
void toastRecords[0]?.data.titel;
// @ts-expect-error Region State is readonly
toastRegionState.toasts.set([]);
declare const toastState: OrigamiToastState;
// @ts-expect-error Toast State is readonly
toastState.open.set(false);
// @ts-expect-error a region factory must supply limit
OrigamiToastRegionOptions.provideFactory(() => ({toaster: signal(typedToasts), duration: signal(5000)}));
// @ts-expect-error a Toast factory supplies a record, not its data
OrigamiToastOptions.provideFactory(() => ({toast: signal({title: 'Saved', kind: 'success'})}));
// @ts-expect-error a Close factory must supply focusableWhenDisabled
OrigamiToastCloseOptions.provideFactory(() => ({disabled: signal(false)}));
void UntypedToasts;
declare const sliderState: OrigamiSliderState;
const sliderPercent: number = sliderState.percent();
void sliderPercent;
// @ts-expect-error Slider State value is readonly
sliderState.value.set(40);
// @ts-expect-error Slider State dragging is readonly
sliderState.dragging.set(true);
const sliderCommits: Observable<number> = sliderState.valueCommit;
void sliderCommits;
// @ts-expect-error a Slider factory must supply step
OrigamiSliderOptions.provideFactory(() => ({value: signal(0), min: signal<number | undefined>(0), max: signal<number | undefined>(100), disabled: signal(false), orientation: signal<OrigamiSliderOrientation>('horizontal')}));
// @ts-expect-error a Slider factory must supply orientation [TS2741]
OrigamiSliderOptions.provideFactory(() => ({value: signal(0), min: signal<number | undefined>(0), max: signal<number | undefined>(100), step: signal(1), disabled: signal(false)}));
// @ts-expect-error a Slider's orientation is horizontal or vertical [TS2322]
OrigamiSliderOptions.provideFactory(() => ({value: signal(0), min: signal<number | undefined>(0), max: signal<number | undefined>(100), step: signal(1), disabled: signal(false), orientation: signal('diagonal')}));
const sliderOrientation: OrigamiSliderOrientation = sliderState.orientation();
void sliderOrientation;
declare const sliderMultipleState: OrigamiSliderMultipleState;
const sliderPercents: readonly number[] = sliderMultipleState.percents();
const sliderMultipleCommits: Observable<readonly number[]> = sliderMultipleState.valueCommit;
const sliderMultipleOrientation: OrigamiSliderOrientation = sliderMultipleState.orientation();
void sliderPercents;
void sliderMultipleCommits;
void sliderMultipleOrientation;
// @ts-expect-error Slider Multiple State value is readonly [TS2339]
sliderMultipleState.value.set([40]);
// @ts-expect-error a Slider Multiple value is a readonly array [TS2339]
sliderMultipleState.value().push(40);
// @ts-expect-error a Slider Multiple factory must supply minStepsBetweenThumbs [TS2741]
OrigamiSliderMultipleOptions.provideFactory(() => ({value: signal<readonly number[]>([]), minValue: signal(0), maxValue: signal(100), step: signal(1), disabled: signal(false), orientation: signal<OrigamiSliderOrientation>('horizontal')}));
// @ts-expect-error a Slider Multiple factory names its lower bound minValue, not min [TS2741]
OrigamiSliderMultipleOptions.provideFactory(() => ({value: signal<readonly number[]>([]), min: signal(0), maxValue: signal(100), step: signal(1), minStepsBetweenThumbs: signal(0), disabled: signal(false), orientation: signal<OrigamiSliderOrientation>('horizontal')}));
// @ts-expect-error a Slider Multiple value is an array of numbers [TS2322]
OrigamiSliderMultipleOptions.provideFactory(() => ({value: signal<readonly string[]>([]), minValue: signal(0), maxValue: signal(100), step: signal(1), minStepsBetweenThumbs: signal(0), disabled: signal(false), orientation: signal<OrigamiSliderOrientation>('horizontal')}));
// @ts-expect-error a Slider Multiple value must be writable [TS2739]
OrigamiSliderMultipleOptions.provideFactory(() => ({value: computed<readonly number[]>(() => []), minValue: signal(0), maxValue: signal(100), step: signal(1), minStepsBetweenThumbs: signal(0), disabled: signal(false), orientation: signal<OrigamiSliderOrientation>('horizontal')}));
// @ts-expect-error a Slider's value is a number
OrigamiSliderOptions.provideFactory(() => ({value: signal('40'), min: signal<number | undefined>(0), max: signal<number | undefined>(100), step: signal(1), disabled: signal(false), orientation: signal<OrigamiSliderOrientation>('horizontal')}));
// @ts-expect-error a Slider's value must be writable
OrigamiSliderOptions.provideFactory(() => ({value: computed(() => 0), min: signal<number | undefined>(0), max: signal<number | undefined>(100), step: signal(1), disabled: signal(false), orientation: signal<OrigamiSliderOrientation>('horizontal')}));
// Positive: a whole Calendar factory, with ordinary signals and readonly bounds.
OrigamiCalendarOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: computed<string | null>(() => '2026-01-01'), maxDate: signal<string | null>(null), dateDisabled: signal((date: string) => date.endsWith('-13')), weekStart: signal<1 | 2 | 3 | 4 | 5 | 6 | 7 | null>(7), locale: signal('en-GB'), today: signal('2026-10-27'), fixedWeeks: signal(true), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error Calendar value must be writable
OrigamiCalendarOptions.provideFactory(() => ({value: computed<string | null>(() => null), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error Calendar value is a string day, never a Date
OrigamiCalendarOptions.provideFactory(() => ({value: signal<Date | null>(null), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error Calendar month must be writable
OrigamiCalendarOptions.provideFactory(() => ({value: signal<string | null>(null), month: computed<string | null>(() => null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error Calendar week start is an ISO weekday from 1 to 7
OrigamiCalendarOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(0), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error a Calendar factory must supply maxDate
OrigamiCalendarOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error Calendar bounds are minDate and maxDate, not Signal Forms' min and max
OrigamiCalendarOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), min: signal<string | null>(null), max: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
OrigamiCalendarCellOptions.provideFactory(() => ({date: input.required<string>()}));
// @ts-expect-error Calendar Cell date is a string
OrigamiCalendarCellOptions.provideFactory(() => ({date: signal(27)}));
OrigamiCalendarHeadingOptions.provideFactory(() => ({id: computed(() => 'heading')}));
// @ts-expect-error a Calendar Heading factory must supply id
OrigamiCalendarHeadingOptions.provideFactory(() => ({}));
declare const calendarState: OrigamiCalendarState;
// @ts-expect-error Calendar State value is readonly
calendarState.value.set('2026-10-27');
// @ts-expect-error Calendar State month is readonly
calendarState.month.set('2026-11');
const calendarMonth: string = calendarState.month();
void calendarMonth;
const calendarDay: OrigamiCalendarDayRecord | undefined = calendarState.weeks()[0]?.[0];
// @ts-expect-error a day record is readonly
calendarDay!.outside = true;
const calendarView: 'days' | 'months' | 'years' = calendarState.view();
const calendarPeriod: OrigamiCalendarPeriodRecord | undefined = calendarState.months()[0]?.[0] ?? calendarState.years()[0]?.[0];
void calendarView;
// @ts-expect-error Calendar period records are readonly
calendarPeriod!.label = 'Oct';
// @ts-expect-error Calendar State view is readonly
calendarState.view.set('months');
// @ts-expect-error Calendar view must be writable
OrigamiCalendarOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: computed<'days' | 'months' | 'years'>(() => 'days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error Calendar view is days, months or years
OrigamiCalendarOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: signal<'days' | 'weeks'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error a Calendar factory must supply columns
OrigamiCalendarOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error a Calendar factory must supply selectedDescription
OrigamiCalendarOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false)}));
// Positive: a whole month Calendar factory, with ordinary signals and readonly bounds.
OrigamiMonthCalendarOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: signal<'months' | 'years'>('months'), minMonth: computed<string | null>(() => '2026-03'), maxMonth: signal<string | null>(null), monthDisabled: signal((month: string) => month.endsWith('-07')), locale: signal('en-GB'), today: signal('2026-10-27'), columns: signal(4), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error a month Calendar has no days view
OrigamiMonthCalendarOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('months'), minMonth: signal<string | null>(null), maxMonth: signal<string | null>(null), monthDisabled: signal(() => false), locale: signal('en-US'), today: signal('2026-10-27'), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error month Calendar bounds are minMonth and maxMonth, not Signal Forms' min and max
OrigamiMonthCalendarOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: signal<'months' | 'years'>('months'), min: signal<string | null>(null), max: signal<string | null>(null), monthDisabled: signal(() => false), locale: signal('en-US'), today: signal('2026-10-27'), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error month Calendar value must be writable
OrigamiMonthCalendarOptions.provideFactory(() => ({value: computed<string | null>(() => null), month: signal<string | null>(null), view: signal<'months' | 'years'>('months'), minMonth: signal<string | null>(null), maxMonth: signal<string | null>(null), monthDisabled: signal(() => false), locale: signal('en-US'), today: signal('2026-10-27'), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// Positive: a whole date field factory, with ordinary signals.
OrigamiDateFieldOptions.provideFactory(() => ({value: signal<string | null>(null), locale: signal('en-GB'), disabled: computed(() => false), readonly: signal(false)}));
// @ts-expect-error date field value must be writable
OrigamiDateFieldOptions.provideFactory(() => ({value: computed<string | null>(() => null), locale: signal('en-US'), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error date field value is a string day, never a Date
OrigamiDateFieldOptions.provideFactory(() => ({value: signal<Date | null>(null), locale: signal('en-US'), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error a date field factory must supply readonly
OrigamiDateFieldOptions.provideFactory(() => ({value: signal<string | null>(null), locale: signal('en-US'), disabled: signal(false)}));
OrigamiDateFieldSegmentOptions.provideFactory(() => ({segment: input.required<OrigamiDateFieldSegmentType>(), placeholder: signal<string | null>('dd')}));
// @ts-expect-error a date field segment is a unit, not any string
OrigamiDateFieldSegmentOptions.provideFactory(() => ({segment: signal('week'), placeholder: signal<string | null>(null)}));
// @ts-expect-error a date field segment factory must supply placeholder
OrigamiDateFieldSegmentOptions.provideFactory(() => ({segment: signal<OrigamiDateFieldSegmentType>('day')}));
// Positive: a whole time field factory, with ordinary signals.
OrigamiTimeFieldOptions.provideFactory(() => ({value: signal<string | null>('09:30'), locale: signal('en-GB'), precision: signal<'minute' | 'second'>('second'), hourCycle: signal<12 | 24 | null>(null), disabled: computed(() => false), readonly: signal(false)}));
// @ts-expect-error time field value must be writable
OrigamiTimeFieldOptions.provideFactory(() => ({value: computed<string | null>(() => null), locale: signal('en-US'), precision: signal<'minute' | 'second'>('minute'), hourCycle: signal<12 | 24 | null>(null), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error time field precision is minute or second, not any string
OrigamiTimeFieldOptions.provideFactory(() => ({value: signal<string | null>(null), locale: signal('en-US'), precision: signal('hour'), hourCycle: signal<12 | 24 | null>(null), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error time field hour cycle is 12, 24 or null, not any number
OrigamiTimeFieldOptions.provideFactory(() => ({value: signal<string | null>(null), locale: signal('en-US'), precision: signal<'minute' | 'second'>('minute'), hourCycle: signal<number | null>(11), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error a time field factory must supply hourCycle
OrigamiTimeFieldOptions.provideFactory(() => ({value: signal<string | null>(null), locale: signal('en-US'), precision: signal<'minute' | 'second'>('minute'), disabled: signal(false), readonly: signal(false)}));
// Positive: a whole date-time field factory, with ordinary signals.
OrigamiDateTimeFieldOptions.provideFactory(() => ({value: signal<string | null>('2026-10-27T09:30'), locale: signal('en-GB'), precision: signal<'minute' | 'second'>('second'), hourCycle: signal<12 | 24 | null>(null), disabled: computed(() => false), readonly: signal(false)}));
// @ts-expect-error date-time field value must be writable
OrigamiDateTimeFieldOptions.provideFactory(() => ({value: computed<string | null>(() => null), locale: signal('en-US'), precision: signal<'minute' | 'second'>('minute'), hourCycle: signal<12 | 24 | null>(null), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error date-time field precision is minute or second, not any string
OrigamiDateTimeFieldOptions.provideFactory(() => ({value: signal<string | null>(null), locale: signal('en-US'), precision: signal('day'), hourCycle: signal<12 | 24 | null>(null), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error a date-time field factory must supply hourCycle
OrigamiDateTimeFieldOptions.provideFactory(() => ({value: signal<string | null>(null), locale: signal('en-US'), precision: signal<'minute' | 'second'>('minute'), disabled: signal(false), readonly: signal(false)}));
declare const dateFieldState: OrigamiDateFieldState;
// @ts-expect-error date field State value is readonly
dateFieldState.value.set('2026-10-27');
const dateFieldPart: OrigamiDateFieldPart | undefined = dateFieldState.segments()[0];
// @ts-expect-error date field parts are readonly
dateFieldPart!.text = '27';
const dateFieldErrorKind: string | undefined = dateFieldState.parseErrors()[0]?.kind;
void dateFieldErrorKind;
// Positive: a whole number field factory, with ordinary signals.
OrigamiNumberFieldOptions.provideFactory(() => ({value: signal<number | null>(null), locale: signal('el-GR'), min: computed<number | undefined>(() => 0), max: signal<number | undefined>(undefined), step: signal(0.5), minimumFractionDigits: signal<number | null>(2), maximumFractionDigits: signal<number | null>(2), useGrouping: computed(() => true), disabled: computed(() => false), readonly: signal(false)}));
// @ts-expect-error number field value must be writable
OrigamiNumberFieldOptions.provideFactory(() => ({value: computed<number | null>(() => null), locale: signal('el-GR'), min: signal<number | undefined>(undefined), max: signal<number | undefined>(undefined), step: signal(1), minimumFractionDigits: signal<number | null>(null), maximumFractionDigits: signal<number | null>(null), useGrouping: signal(true), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error number field value is a number, never its text
OrigamiNumberFieldOptions.provideFactory(() => ({value: signal<string | null>(null), locale: signal('el-GR'), min: signal<number | undefined>(undefined), max: signal<number | undefined>(undefined), step: signal(1), minimumFractionDigits: signal<number | null>(null), maximumFractionDigits: signal<number | null>(null), useGrouping: signal(true), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error number field bounds are undefined when absent, as Signal Forms writes them, never null
OrigamiNumberFieldOptions.provideFactory(() => ({value: signal<number | null>(null), locale: signal('el-GR'), min: signal<number | null>(null), max: signal<number | undefined>(undefined), step: signal(1), minimumFractionDigits: signal<number | null>(null), maximumFractionDigits: signal<number | null>(null), useGrouping: signal(true), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error a number field factory must supply useGrouping
OrigamiNumberFieldOptions.provideFactory(() => ({value: signal<number | null>(null), locale: signal('el-GR'), min: signal<number | undefined>(undefined), max: signal<number | undefined>(undefined), step: signal(1), minimumFractionDigits: signal<number | null>(null), maximumFractionDigits: signal<number | null>(null), disabled: signal(false), readonly: signal(false)}));
declare const numberFieldState: OrigamiNumberFieldState;
// @ts-expect-error number field State value is readonly
numberFieldState.value.set(1);
const numberFieldValue: number | null = numberFieldState.value();
const numberFieldErrorKind: string | undefined = numberFieldState.parseErrors()[0]?.kind;
void numberFieldValue;
void numberFieldErrorKind;
// Positive: a whole OTP field factory, with ordinary signals.
OrigamiOtpFieldOptions.provideFactory(() => ({value: signal(''), length: computed(() => 6), mask: signal(false), disabled: computed(() => false), readonly: signal(false)}));
// @ts-expect-error OTP field value must be writable
OrigamiOtpFieldOptions.provideFactory(() => ({value: computed(() => ''), length: signal(6), mask: signal(false), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error OTP field value is a digit string, never a number
OrigamiOtpFieldOptions.provideFactory(() => ({value: signal(123456), length: signal(6), mask: signal(false), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error OTP field value is a string, empty when nothing is typed, never null
OrigamiOtpFieldOptions.provideFactory(() => ({value: signal<string | null>(null), length: signal(6), mask: signal(false), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error an OTP field factory must supply mask
OrigamiOtpFieldOptions.provideFactory(() => ({value: signal(''), length: signal(6), disabled: signal(false), readonly: signal(false)}));
declare const otpFieldState: OrigamiOtpFieldState;
// @ts-expect-error OTP field State value is readonly
otpFieldState.value.set('123456');
const otpFieldComplete: boolean = otpFieldState.complete();
const otpFieldCell: OrigamiOtpFieldCell | undefined = otpFieldState.cells()[0];
const otpFieldChar: string | null = otpFieldCell!.char;
// @ts-expect-error OTP field cell records are readonly
otpFieldCell!.selected = true;
void otpFieldComplete;
void otpFieldChar;
// Positive: a whole file field factory, with ordinary signals.
OrigamiFileFieldOptions.provideFactory(() => ({value: signal<File | null>(null), disabled: computed(() => false)}));
// @ts-expect-error file field value must be writable
OrigamiFileFieldOptions.provideFactory(() => ({value: computed<File | null>(() => null), disabled: signal(false)}));
// @ts-expect-error file field value is one File or null, never a list
OrigamiFileFieldOptions.provideFactory(() => ({value: signal<readonly File[]>([]), disabled: signal(false)}));
// @ts-expect-error a file field factory must supply disabled
OrigamiFileFieldOptions.provideFactory(() => ({value: signal<File | null>(null)}));
declare const fileFieldState: OrigamiFileFieldState;
// @ts-expect-error file field State value is readonly
fileFieldState.value.set(null);
const fileFieldValue: File | null = fileFieldState.value();
const fileFieldDisabled: boolean = fileFieldState.disabled();
void fileFieldValue;
void fileFieldDisabled;
// Positive: whole Progress factories, with plain and computed signals; nothing is writable.
OrigamiProgressOptions.provideFactory(() => ({value: signal<number | null>(null), max: signal(4), valueText: signal<string | null>(null)}));
OrigamiProgressOptions.provideFactory(() => ({value: computed(() => 2), max: computed(() => 4), valueText: computed(() => 'Βήμα 2 από 4')}));
// @ts-expect-error a Progress factory must supply valueText
OrigamiProgressOptions.provideFactory(() => ({value: signal<number | null>(2), max: signal(4)}));
// @ts-expect-error Progress value is a number or null, never a string
OrigamiProgressOptions.provideFactory(() => ({value: signal('2'), max: signal(4), valueText: signal<string | null>(null)}));
// @ts-expect-error Progress valueText is a string or null
OrigamiProgressOptions.provideFactory(() => ({value: signal<number | null>(2), max: signal(4), valueText: signal(50)}));
declare const progressState: OrigamiProgressState;
// @ts-expect-error Progress State value is readonly
progressState.value.set(2);
// @ts-expect-error Progress State complete is readonly
progressState.complete.update((complete) => !complete);
const progressValue: number | null = progressState.value();
const progressPercent: number | null = progressState.percent();
const progressComplete: boolean = progressState.complete();
const progressText: string | null = progressState.valueText();
void progressValue;
void progressPercent;
void progressComplete;
void progressText;
// Positive: whole Meter factories, with plain and computed signals; nothing is writable.
OrigamiMeterOptions.provideFactory(() => ({value: signal(40), min: signal(10), max: signal(70), valueText: signal<string | null>(null)}));
OrigamiMeterOptions.provideFactory(() => ({value: computed(() => 3), min: computed(() => 0), max: computed(() => 4), valueText: computed(() => '3 από 4')}));
// @ts-expect-error a Meter factory must supply min
OrigamiMeterOptions.provideFactory(() => ({value: signal(40), max: signal(70), valueText: signal<string | null>(null)}));
// @ts-expect-error a Meter factory must supply valueText
OrigamiMeterOptions.provideFactory(() => ({value: signal(40), min: signal(10), max: signal(70)}));
// @ts-expect-error Meter value is a number, never a string
OrigamiMeterOptions.provideFactory(() => ({value: signal('40'), min: signal(10), max: signal(70), valueText: signal<string | null>(null)}));
// @ts-expect-error Meter value is a number, never null: a meter has no unknown state
OrigamiMeterOptions.provideFactory(() => ({value: signal<number | null>(null), min: signal(10), max: signal(70), valueText: signal<string | null>(null)}));
declare const meterState: OrigamiMeterState;
// @ts-expect-error Meter State value is readonly
meterState.value.set(2);
const meterValue: number = meterState.value();
const meterPercent: number = meterState.percent();
const meterText: string = meterState.valueText();
void meterValue;
void meterPercent;
void meterText;
// Positive: whole Pagination factories, with a plain writable page and computed counts.
OrigamiPaginationOptions.provideFactory(() => ({page: signal(1), total: signal(95), pageSize: signal(10), siblings: signal(1), boundaries: signal(1)}));
OrigamiPaginationOptions.provideFactory(() => ({page: model(3), total: computed(() => 95), pageSize: computed(() => 10), siblings: computed(() => 2), boundaries: computed(() => 0)}));
// @ts-expect-error a Pagination factory must supply total
OrigamiPaginationOptions.provideFactory(() => ({page: signal(1), pageSize: signal(10), siblings: signal(1), boundaries: signal(1)}));
// @ts-expect-error a Pagination factory must supply pageSize
OrigamiPaginationOptions.provideFactory(() => ({page: signal(1), total: signal(95), siblings: signal(1), boundaries: signal(1)}));
// @ts-expect-error Pagination page is writable: parts write it
OrigamiPaginationOptions.provideFactory(() => ({page: computed(() => 1), total: signal(95), pageSize: signal(10), siblings: signal(1), boundaries: signal(1)}));
// @ts-expect-error Pagination page is a number, never a string
OrigamiPaginationOptions.provideFactory(() => ({page: signal('1'), total: signal(95), pageSize: signal(10), siblings: signal(1), boundaries: signal(1)}));
// @ts-expect-error Pagination total is a number, never null
OrigamiPaginationOptions.provideFactory(() => ({page: signal(1), total: signal<number | null>(null), pageSize: signal(10), siblings: signal(1), boundaries: signal(1)}));
OrigamiPaginationItemOptions.provideFactory(() => ({page: computed(() => 3)}));
// @ts-expect-error a page item's page is a number, never a string
OrigamiPaginationItemOptions.provideFactory(() => ({page: signal('3')}));
declare const paginationState: OrigamiPaginationState;
// @ts-expect-error Pagination State page is readonly
paginationState.page.set(2);
// @ts-expect-error Pagination State range is readonly
paginationState.range.set([]);
const paginationPage: number = paginationState.page();
const paginationCount: number = paginationState.pageCount();
const paginationFrom: number = paginationState.from();
const paginationTo: number = paginationState.to();
const paginationPrevious: number | null = paginationState.previous();
const paginationNext: number | null = paginationState.next();
const paginationRange: readonly OrigamiPaginationRecord[] = paginationState.range();
// @ts-expect-error previous is null on the first page
const paginationPreviousNumber: number = paginationState.previous();
for (const record of paginationRange) {
  if (record.type === 'page') {
    const recordPage: number = record.page;
    const recordKey: \`page-\${number}\` = record.key;
    void recordPage;
    void recordKey;
  } else {
    const gapKey: 'ellipsis-start' | 'ellipsis-end' = record.key;
    // @ts-expect-error a gap has no page
    void record.page;
    void gapKey;
  }
}
void paginationPage;
void paginationCount;
void paginationFrom;
void paginationTo;
void paginationPrevious;
void paginationNext;
void paginationPreviousNumber;
// Positive: whole Stepper factories with plain and computed signals; a Step's field takes a declared tree and an inferred branch.
interface StepperShipping { name: string; address: string }
declare const declaredShipping: FieldTree<StepperShipping>;
const stepperForm = form(signal({shipping: {name: '', address: ''}, payment: {card: ''}}));
OrigamiStepperOptions.provideFactory(() => ({value: signal<string | null>(null), linear: signal(true), disabled: computed(() => false)}));
OrigamiStepperStepOptions.provideFactory(() => ({value: signal('shipping'), field: signal<FieldTree<unknown> | undefined>(declaredShipping), disabled: signal(false)}));
OrigamiStepperStepOptions.provideFactory(() => ({value: computed(() => 'shipping'), field: computed(() => stepperForm.shipping), disabled: computed(() => false)}));
OrigamiStepperTriggerOptions.provideFactory(() => ({value: signal('shipping'), id: signal('shipping-trigger'), focusableWhenDisabled: signal(false)}));
// @ts-expect-error a Stepper factory must supply linear [TS2741]
OrigamiStepperOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false)}));
// @ts-expect-error a Stepper value is writable: user moves write it [TS2739]
OrigamiStepperOptions.provideFactory(() => ({value: computed(() => null), linear: signal(false), disabled: signal(false)}));
// @ts-expect-error a Step factory must supply field [TS2741]
OrigamiStepperStepOptions.provideFactory(() => ({value: signal('shipping'), disabled: signal(false)}));
// @ts-expect-error a Step field is a Signal Forms tree, not a value [TS2322]
OrigamiStepperStepOptions.provideFactory(() => ({value: signal('shipping'), field: signal({name: ''}), disabled: signal(false)}));
// @ts-expect-error a Trigger factory must supply id [TS2741]
OrigamiStepperTriggerOptions.provideFactory(() => ({value: signal('shipping'), focusableWhenDisabled: signal(false)}));
declare const stepperState: OrigamiStepperState;
declare const stepperStepState: OrigamiStepperStepState;
// @ts-expect-error Stepper State value is readonly [TS2339]
stepperState.value.set('payment');
// @ts-expect-error Step State current is readonly [TS2339]
stepperStepState.current.set(true);
const stepperValue: string | null = stepperState.value();
const stepperIndex: number = stepperState.index();
const stepperHasNext: boolean = stepperState.hasNext();
const stepComplete: boolean = stepperStepState.complete();
const stepReachable: boolean = stepperStepState.reachable();
void stepperValue;
void stepperIndex;
void stepperHasNext;
void stepComplete;
void stepReachable;
// Positive: whole table of contents link factories, with a plain or computed heading.
OrigamiTocLinkOptions.provideFactory(() => ({heading: signal('install')}));
OrigamiTocLinkOptions.provideFactory(() => ({heading: computed(() => 'install')}));
// @ts-expect-error a table of contents link factory must supply heading
OrigamiTocLinkOptions.provideFactory(() => ({}));
// @ts-expect-error a table of contents link heading is a string, never a number
OrigamiTocLinkOptions.provideFactory(() => ({heading: signal(1)}));
// @ts-expect-error a table of contents link heading is never null
OrigamiTocLinkOptions.provideFactory(() => ({heading: signal<string | null>(null)}));
declare const tocState: OrigamiTocState;
// @ts-expect-error table of contents State current is readonly
tocState.current.set('install');
const tocCurrent: string | null = tocState.current();
// @ts-expect-error table of contents State current is null above the first heading
const tocCurrentString: string = tocState.current();
// @ts-expect-error the table of contents root has no inputs, so no Options token
void tocEntry.OrigamiTocOptions;
void tocCurrent;
void tocCurrentString;
// Positive: whole Sort factories, with a plain writable sort and computed policy.
OrigamiSortOptions.provideFactory(() => ({sort: signal<OrigamiSortDescriptor | null>(null), start: signal<OrigamiSortDirection>('ascending'), clearable: signal(false), disabled: signal(false)}));
OrigamiSortOptions.provideFactory(() => ({sort: model<OrigamiSortDescriptor | null>({column: 'name', direction: 'descending'}), start: computed((): OrigamiSortDirection => 'descending'), clearable: computed(() => true), disabled: computed(() => false)}));
// @ts-expect-error a Sort factory must supply disabled [TS2741]
OrigamiSortOptions.provideFactory(() => ({sort: signal<OrigamiSortDescriptor | null>(null), start: signal<OrigamiSortDirection>('ascending'), clearable: signal(false)}));
// @ts-expect-error Sort sort is writable: Sort Buttons write it [TS2739]
OrigamiSortOptions.provideFactory(() => ({sort: computed((): OrigamiSortDescriptor | null => null), start: signal<OrigamiSortDirection>('ascending'), clearable: signal(false), disabled: signal(false)}));
// @ts-expect-error a Sort direction is ascending or descending, never asc [TS2322]
OrigamiSortOptions.provideFactory(() => ({sort: signal<OrigamiSortDescriptor | null>(null), start: signal('asc'), clearable: signal(false), disabled: signal(false)}));
OrigamiSortHeaderOptions.provideFactory(() => ({column: computed(() => 'name')}));
// @ts-expect-error a Sort Header column is a string [TS2322]
OrigamiSortHeaderOptions.provideFactory(() => ({column: signal(1)}));
// @ts-expect-error a descriptor's direction is ascending or descending, never asc [TS2322]
const sortAsc: OrigamiSortDescriptor = {column: 'name', direction: 'asc'};
declare const sortState: OrigamiSortState;
// @ts-expect-error Sort State sort is readonly [TS2339]
sortState.sort.set(null);
// @ts-expect-error Sort State disabled is readonly [TS2339]
sortState.disabled.set(true);
const sortValue: OrigamiSortDescriptor | null = sortState.sort();
const sortDisabled: boolean = sortState.disabled();
declare const sortHeaderState: OrigamiSortHeaderState;
// @ts-expect-error Sort Header State next is readonly [TS2339]
sortHeaderState.next.set(null);
// @ts-expect-error Sort Header State direction is readonly [TS2339]
sortHeaderState.direction.set('ascending');
const sortDirection: OrigamiSortDirection | null = sortHeaderState.direction();
// @ts-expect-error an inactive header's direction is null [TS2322]
const sortDirectionOnly: OrigamiSortDirection = sortHeaderState.direction();
const sortNext: OrigamiSortDescriptor | null = sortHeaderState.next();
if (sortNext !== null) {
  const sortColumn: string = sortNext.column;
  // @ts-expect-error a descriptor's column is readonly [TS2540]
  sortNext.column = 'submitted';
  void sortColumn;
}
void sortAsc;
void sortValue;
void sortDisabled;
void sortDirection;
void sortDirectionOnly;
// Positive: whole Fieldset factories with plain and computed signals; the root's field takes a declared tree and an inferred branch.
interface FieldsetAddress { street: string; city: string }
declare const declaredAddress: FieldTree<FieldsetAddress>;
const fieldsetForm = form(signal({address: {street: '', city: ''}, newsletter: false}));
OrigamiFieldsetOptions.provideFactory(() => ({field: signal<FieldTree<unknown> | undefined>(declaredAddress)}));
OrigamiFieldsetOptions.provideFactory(() => ({field: computed(() => fieldsetForm.address)}));
OrigamiFieldsetOptions.provideFactory(() => ({field: signal(undefined)}));
OrigamiFieldsetLegendOptions.provideFactory(() => ({id: signal('billing-legend')}));
OrigamiFieldsetDescriptionOptions.provideFactory(() => ({id: computed(() => 'billing-hint')}));
OrigamiFieldsetErrorOptions.provideFactory(() => ({id: signal('billing-error')}));
// @ts-expect-error a Fieldset factory must supply field [TS2741]
OrigamiFieldsetOptions.provideFactory(() => ({}));
// @ts-expect-error a Fieldset field is a Signal Forms tree, not a value [TS2322]
OrigamiFieldsetOptions.provideFactory(() => ({field: signal({street: ''})}));
// @ts-expect-error a Legend factory must supply id [TS2741]
OrigamiFieldsetLegendOptions.provideFactory(() => ({}));
// @ts-expect-error an Error ID is a string [TS2322]
OrigamiFieldsetErrorOptions.provideFactory(() => ({id: signal(1)}));
declare const fieldsetState: OrigamiFieldsetState;
// @ts-expect-error Fieldset State errorsShown is readonly [TS2339]
fieldsetState.errorsShown.set(true);
// @ts-expect-error Fieldset State has no required signal [TS2339]
void fieldsetState.required;
const fieldsetDisabled: boolean = fieldsetState.disabled();
const fieldsetTouched: boolean = fieldsetState.touched();
const fieldsetErrors: readonly ValidationError[] = fieldsetState.errors();
void fieldsetDisabled;
void fieldsetTouched;
void fieldsetErrors;
// Positive: whole Checkbox group factories with plain and computed signals; State is readonly.
OrigamiCheckboxGroupOptions.provideFactory(() => ({value: signal<readonly string[]>([]), disabled: signal(false)}));
OrigamiCheckboxGroupOptions.provideFactory(() => ({value: signal<string[]>(['olive']), disabled: computed(() => false)}));
OrigamiCheckboxGroupItemOptions.provideFactory(() => ({value: signal('olive'), disabled: signal(false), focusableWhenDisabled: computed(() => true), id: signal('olive')}));
OrigamiCheckboxGroupParentOptions.provideFactory(() => ({disabled: computed(() => false), focusableWhenDisabled: signal(false), id: signal('all')}));
// @ts-expect-error a Checkbox group factory must supply disabled [TS2741]
OrigamiCheckboxGroupOptions.provideFactory(() => ({value: signal<readonly string[]>([])}));
// @ts-expect-error a Checkbox group value is writable: members write it [TS2739]
OrigamiCheckboxGroupOptions.provideFactory(() => ({value: computed<readonly string[]>(() => []), disabled: signal(false)}));
// @ts-expect-error a Checkbox group value holds strings [TS2322]
OrigamiCheckboxGroupOptions.provideFactory(() => ({value: signal<readonly number[]>([]), disabled: signal(false)}));
// @ts-expect-error a Checkbox group Item factory must supply value [TS2741]
OrigamiCheckboxGroupItemOptions.provideFactory(() => ({disabled: signal(false), focusableWhenDisabled: signal(false), id: signal('olive')}));
// @ts-expect-error a Checkbox group Item value is a string [TS2322]
OrigamiCheckboxGroupItemOptions.provideFactory(() => ({value: signal(1), disabled: signal(false), focusableWhenDisabled: signal(false), id: signal('olive')}));
// @ts-expect-error a Checkbox group Parent factory must supply id [TS2741]
OrigamiCheckboxGroupParentOptions.provideFactory(() => ({disabled: signal(false), focusableWhenDisabled: signal(false)}));
declare const checkboxGroupState: OrigamiCheckboxGroupState;
// @ts-expect-error Checkbox group State value is readonly [TS2339]
checkboxGroupState.value.set([]);
// @ts-expect-error Checkbox group State value is a readonly array [TS2339]
checkboxGroupState.value().push('olive');
// @ts-expect-error Checkbox group State disabled is readonly [TS2339]
checkboxGroupState.disabled.set(true);
const checkboxGroupValue: readonly string[] = checkboxGroupState.value();
const checkboxGroupDisabled: boolean = checkboxGroupState.disabled();
void checkboxGroupValue;
void checkboxGroupDisabled;
// Positive: whole password field factories, with a plain writable visibility and computed policy.
OrigamiPasswordFieldOptions.provideFactory(() => ({visible: signal(false), disabled: signal(false)}));
OrigamiPasswordFieldOptions.provideFactory(() => ({visible: model(true), disabled: computed(() => false)}));
// @ts-expect-error a password field factory must supply disabled [TS2741]
OrigamiPasswordFieldOptions.provideFactory(() => ({visible: signal(false)}));
// @ts-expect-error password field visible is writable: Toggles and the remask write it [TS2739]
OrigamiPasswordFieldOptions.provideFactory(() => ({visible: computed(() => false), disabled: signal(false)}));
// @ts-expect-error password field visible is a boolean [TS2322]
OrigamiPasswordFieldOptions.provideFactory(() => ({visible: signal('shown'), disabled: signal(false)}));
declare const passwordState: OrigamiPasswordFieldState;
// @ts-expect-error password field State visible is readonly [TS2339]
passwordState.visible.set(true);
// @ts-expect-error password field State disabled is readonly [TS2339]
passwordState.disabled.set(true);
const passwordVisible: boolean = passwordState.visible();
const passwordDisabled: boolean = passwordState.disabled();
// Positive: whole Rating factories with plain and computed policy; the item value is a number.
OrigamiRatingOptions.provideFactory(() => ({value: signal<number | null>(null), disabled: signal(false), clearable: signal(false)}));
OrigamiRatingOptions.provideFactory(() => ({value: model<number | null>(3), disabled: computed(() => false), clearable: computed(() => true)}));
OrigamiRatingItemOptions.provideFactory(() => ({value: computed(() => 2.5)}));
// @ts-expect-error a Rating factory must supply clearable [TS2741]
OrigamiRatingOptions.provideFactory(() => ({value: signal<number | null>(null), disabled: signal(false)}));
// @ts-expect-error a Rating value is writable: items write it [TS2739]
OrigamiRatingOptions.provideFactory(() => ({value: computed<number | null>(() => null), disabled: signal(false), clearable: signal(false)}));
// @ts-expect-error a Rating value is a number [TS2322]
OrigamiRatingOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false), clearable: signal(false)}));
// @ts-expect-error a Rating item value is a number [TS2322]
OrigamiRatingItemOptions.provideFactory(() => ({value: signal('3')}));
declare const ratingState: OrigamiRatingState;
// @ts-expect-error Rating State value is readonly [TS2339]
ratingState.value.set(3);
// @ts-expect-error Rating State preview is readonly [TS2339]
ratingState.preview.set(3);
// @ts-expect-error Rating State disabled is readonly [TS2339]
ratingState.disabled.set(true);
const ratingValue: number | null = ratingState.value();
const ratingPreview: number | null = ratingState.preview();
const ratingDisabled: boolean = ratingState.disabled();
void ratingValue;
void ratingPreview;
void ratingDisabled;
// Positive: whole Splitter factories; the layout is a writable record of numbers.
OrigamiSplitterOptions.provideFactory(() => ({layout: signal<OrigamiSplitterLayout>({}), orientation: signal<OrigamiSplitterOrientation>('horizontal'), keyboardStep: signal(5)}));
OrigamiSplitterOptions.provideFactory(() => ({layout: model<OrigamiSplitterLayout>({sidebar: 25}), orientation: computed<OrigamiSplitterOrientation>(() => 'vertical'), keyboardStep: computed(() => 10)}));
OrigamiSplitterPanelOptions.provideFactory(() => ({id: signal('side'), value: signal<string | undefined>('sidebar'), defaultSize: signal(25), min: signal(15), max: signal(40), collapsible: signal(true), collapsedSize: signal(0)}));
OrigamiSplitterHandleOptions.provideFactory(() => ({primary: signal<OrigamiSplitterHandlePrimary>('after'), disabled: computed(() => false)}));
// @ts-expect-error a Splitter layout is writable: Handles write it [TS2739]
OrigamiSplitterOptions.provideFactory(() => ({layout: computed<OrigamiSplitterLayout>(() => ({})), orientation: signal<OrigamiSplitterOrientation>('horizontal'), keyboardStep: signal(5)}));
// @ts-expect-error a Splitter layout holds numbers [TS2322]
OrigamiSplitterOptions.provideFactory(() => ({layout: signal<Record<string, string>>({}), orientation: signal<OrigamiSplitterOrientation>('horizontal'), keyboardStep: signal(5)}));
// @ts-expect-error a Splitter orientation is horizontal or vertical [TS2322]
OrigamiSplitterOptions.provideFactory(() => ({layout: signal<OrigamiSplitterLayout>({}), orientation: signal<'both'>('both'), keyboardStep: signal(5)}));
// @ts-expect-error a panel factory must supply collapsedSize [TS2741]
OrigamiSplitterPanelOptions.provideFactory(() => ({id: signal('side'), value: signal<string | undefined>(undefined), defaultSize: signal(25), min: signal(0), max: signal(100), collapsible: signal(false)}));
// @ts-expect-error a Handle primary is before or after [TS2322]
OrigamiSplitterHandleOptions.provideFactory(() => ({primary: signal<'start'>('start'), disabled: signal(false)}));
declare const splitterState: OrigamiSplitterState;
declare const splitterPanelState: OrigamiSplitterPanelState;
// @ts-expect-error Splitter State layout is readonly [TS2339]
splitterState.layout.set({});
// @ts-expect-error Splitter State dragging is readonly [TS2339]
splitterState.dragging.set(true);
// @ts-expect-error Splitter panel State size is readonly [TS2339]
splitterPanelState.size.set(10);
const splitterLayout: OrigamiSplitterLayout = splitterState.layout();
const splitterOrientation: OrigamiSplitterOrientation = splitterState.orientation();
const splitterDragging: boolean = splitterState.dragging();
const splitterCommits: Observable<OrigamiSplitterLayout> = splitterState.layoutCommit;
const splitterPanelSize: number = splitterPanelState.size();
const splitterPanelCollapsed: boolean = splitterPanelState.collapsed();
void splitterLayout;
void splitterOrientation;
void splitterDragging;
void splitterCommits;
void splitterPanelSize;
void splitterPanelCollapsed;
// Positive: whole Reorder list factories; values are strings, numbers or booleans.
declare const reorderMessages: OrigamiReorderMessages;
OrigamiReorderListOptions.provideFactory(() => ({value: signal<readonly string[]>([]), disabled: signal(false), messages: signal(reorderMessages)}));
OrigamiReorderListOptions.provideFactory(() => ({value: model<readonly number[]>([1, 2]), disabled: computed(() => false), messages: computed(() => reorderMessages)}));
OrigamiReorderItemOptions.provideFactory(() => ({value: signal(true), label: signal<string | null>(null), disabled: signal(false)}));
OrigamiReorderMoveOptions.provideFactory(() => ({direction: signal<OrigamiReorderDirection>('last')}));
// @ts-expect-error a Move direction is up, down, first or last [TS2322]
OrigamiReorderMoveOptions.provideFactory(() => ({direction: signal<'sideways'>('sideways')}));
const reorderTranslated: OrigamiReorderMessages = {
  instructions: 'Πατήστε Space για να το πιάσετε.',
  grabbed: (event: OrigamiReorderMessageEvent) => event.label + ' ' + event.position + '/' + event.total,
  moved: ({label, position}) => label + ' ' + position,
  dropped: ({label, from, position}) => label + ' ' + from + '→' + position,
  canceled: (event: OrigamiReorderCancelEvent) => event.label + ' ' + event.reason,
};
void reorderTranslated;
// @ts-expect-error a Reorder list value is writable: moves write it [TS2739]
OrigamiReorderListOptions.provideFactory(() => ({value: computed<readonly string[]>(() => []), disabled: signal(false), messages: signal(reorderMessages)}));
// @ts-expect-error a Reorder list value holds strings, numbers or booleans [TS2322]
OrigamiReorderListOptions.provideFactory(() => ({value: signal<readonly {id: string}[]>([]), disabled: signal(false), messages: signal(reorderMessages)}));
// @ts-expect-error a Reorder list factory must supply messages [TS2741]
OrigamiReorderListOptions.provideFactory(() => ({value: signal<readonly string[]>([]), disabled: signal(false)}));
// @ts-expect-error an item label is a string or null, not undefined [TS2322]
OrigamiReorderItemOptions.provideFactory(() => ({value: signal('a'), label: signal<string | undefined>(undefined), disabled: signal(false)}));
// @ts-expect-error messages are replaced whole: every formatter is required [TS2741]
const reorderPartial: OrigamiReorderMessages = {instructions: '', grabbed: () => '', moved: () => '', dropped: () => ''};
void reorderPartial;
// @ts-expect-error a cancel's reason is user or changed [TS2367]
const reorderReason = (event: OrigamiReorderCancelEvent): boolean => event.reason === 'timeout';
void reorderReason;
declare const reorderState: OrigamiReorderListState<number>;
// @ts-expect-error Reorder list State value is readonly [TS2339]
reorderState.value.set([]);
// @ts-expect-error Reorder list State active is readonly [TS2339]
reorderState.active.set(null);
// @ts-expect-error Reorder list State status is readonly [TS2339]
reorderState.status.set('');
const reorderValue: readonly number[] = reorderState.value();
const reorderActive: number | null = reorderState.active();
const reorderStatus: string = reorderState.status();
const reorderDisabled: boolean = reorderState.disabled();
void reorderValue;
void reorderActive;
void reorderStatus;
void reorderDisabled;
// Positive: whole Tree factories with plain and computed policy; values are strings.
OrigamiTreeSingleOptions.provideFactory(() => ({value: signal<string | null>(null), expanded: signal<readonly string[]>([]), disabled: signal(false)}));
OrigamiTreeMultipleOptions.provideFactory(() => ({value: model<readonly string[]>([]), expanded: signal<readonly string[]>(['a']), disabled: computed(() => false)}));
OrigamiTreeItemOptions.provideFactory(() => ({value: computed(() => 'docs'), disabled: signal(false), focusableWhenDisabled: signal(false), label: signal<string | null>(null), hiding: signal<'hidden' | 'until-found'>('until-found')}));
// @ts-expect-error a Tree factory must supply expanded [TS2741]
OrigamiTreeSingleOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false)}));
// @ts-expect-error a Tree's expansion is writable: items write it [TS2739]
OrigamiTreeSingleOptions.provideFactory(() => ({value: signal<string | null>(null), expanded: computed<readonly string[]>(() => []), disabled: signal(false)}));
// @ts-expect-error a Multiple value is an array [TS2322]
OrigamiTreeMultipleOptions.provideFactory(() => ({value: signal<string | null>(null), expanded: signal<readonly string[]>([]), disabled: signal(false)}));
// @ts-expect-error a Tree item factory must supply hiding [TS2741]
OrigamiTreeItemOptions.provideFactory(() => ({value: computed(() => 'docs'), disabled: signal(false), focusableWhenDisabled: signal(false), label: signal<string | null>(null)}));
// @ts-expect-error a Tree item value is a string [TS2322]
OrigamiTreeItemOptions.provideFactory(() => ({value: signal(3), disabled: signal(false), focusableWhenDisabled: signal(false), label: signal<string | null>(null), hiding: signal<'hidden' | 'until-found'>('hidden')}));
declare const treeState: OrigamiTreeState;
declare const treeItemState: OrigamiTreeItemState;
// @ts-expect-error Tree State expanded is readonly [TS2339]
treeState.expanded.set([]);
// @ts-expect-error Tree item State expanded is readonly [TS2339]
treeItemState.expanded.set(true);
const treeExpanded: readonly string[] = treeState.expanded();
const treeDisabled: boolean = treeState.disabled();
const treeItemLevel: number = treeItemState.level();
const treeItemBranch: boolean = treeItemState.branch();
const treeItemSelected: boolean = treeItemState.selected();
void treeExpanded;
void treeDisabled;
void treeItemLevel;
void treeItemBranch;
void treeItemSelected;
// Positive: whole colour factories with plain and computed policy; values are OrigamiColor | null.
OrigamiColorPickerOptions.provideFactory(() => ({value: signal<OrigamiColor | null>(null), disabled: computed(() => false)}));
OrigamiColorSliderOptions.provideFactory(() => ({value: model<OrigamiColor | null>(OrigamiColor.hsb(210, 70, 40)), disabled: signal(false), channel: computed<OrigamiColorChannel>(() => 'hue'), space: signal<OrigamiColorSpace | undefined>(undefined), orientation: signal<'horizontal' | 'vertical'>('vertical'), valueText: signal<OrigamiColorValueText | undefined>((color, channel) => String(color.get(channel)))}));
// @ts-expect-error a picker value is writable: parts write it [TS2739]
OrigamiColorPickerOptions.provideFactory(() => ({value: computed<OrigamiColor | null>(() => null), disabled: signal(false)}));
// @ts-expect-error a picker value is a colour, not text [TS2322]
OrigamiColorPickerOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false)}));
// @ts-expect-error a colour slider factory must supply channel [TS2741]
OrigamiColorSliderOptions.provideFactory(() => ({value: signal<OrigamiColor | null>(null), disabled: signal(false), space: signal<OrigamiColorSpace | undefined>(undefined), orientation: signal<'horizontal' | 'vertical'>('horizontal'), valueText: signal<OrigamiColorValueText | undefined>(undefined)}));
// @ts-expect-error a channel is one of the named channels [TS2322]
OrigamiColorSliderOptions.provideFactory(() => ({value: signal<OrigamiColor | null>(null), disabled: signal(false), channel: signal('chroma'), space: signal<OrigamiColorSpace | undefined>(undefined), orientation: signal<'horizontal' | 'vertical'>('horizontal'), valueText: signal<OrigamiColorValueText | undefined>(undefined)}));
declare const colorPickerState: OrigamiColorPickerState;
declare const colorSliderState: OrigamiColorSliderState;
// @ts-expect-error picker State value is readonly [TS2339]
colorPickerState.value.set(null);
// @ts-expect-error colour slider State channel is readonly [TS2339]
colorSliderState.channel.set('hue');
const colorPickerValue: OrigamiColor | null = colorPickerState.value();
const colorPickerReadonly: boolean = colorPickerState.readonly();
const colorSliderSpace: OrigamiColorSpace = colorSliderState.space();
const colorSliderChannelValue: number = colorSliderState.channelValue();
void colorPickerValue;
void colorPickerReadonly;
void colorSliderSpace;
void colorSliderChannelValue;
// Positive: a whole area factory and an axis factory with computed policy.
OrigamiColorAreaOptions.provideFactory(() => ({value: signal<OrigamiColor | null>(null), disabled: computed(() => false), space: signal<'hsb' | 'hsl'>('hsl'), valueText: signal<OrigamiColorValueText | undefined>((color, channel) => String(color.get(channel)))}));
OrigamiColorAreaSliderOptions.provideFactory(() => ({axis: computed<'x' | 'y'>(() => 'y')}));
// @ts-expect-error an area's value is writable: it writes it [TS2739]
OrigamiColorAreaOptions.provideFactory(() => ({value: computed<OrigamiColor | null>(() => null), disabled: signal(false), space: signal<'hsb'>('hsb'), valueText: signal(undefined)}));
// @ts-expect-error an area's space is hsb or hsl [TS2322]
OrigamiColorAreaOptions.provideFactory(() => ({value: signal<OrigamiColor | null>(null), disabled: signal(false), space: signal<'rgb'>('rgb'), valueText: signal(undefined)}));
// @ts-expect-error an axis is x or y [TS2322]
OrigamiColorAreaSliderOptions.provideFactory(() => ({axis: signal<'z'>('z')}));
declare const colorAreaState: OrigamiColorAreaState;
// @ts-expect-error area State value is readonly [TS2339]
colorAreaState.value.set(null);
const colorAreaX: number = colorAreaState.x();
const colorAreaDragging: boolean = colorAreaState.dragging();
const colorAreaCommits: Observable<OrigamiColor | null> = colorAreaState.valueCommit;
void colorAreaX;
void colorAreaDragging;
void colorAreaCommits;
// Positive: the S3 parts' whole factories.
OrigamiColorFieldOptions.provideFactory(() => ({value: signal<OrigamiColor | null>(null), disabled: computed(() => false), format: signal<OrigamiColorFormat>('hsl')}));
OrigamiColorFieldInputOptions.provideFactory(() => ({id: computed(() => 'accent-input')}));
OrigamiColorSwatchGroupOptions.provideFactory(() => ({value: model<OrigamiColor | null>(null), disabled: signal(false)}));
OrigamiColorSwatchItemOptions.provideFactory(() => ({color: computed(() => OrigamiColor.hsb(0, 100, 100)), disabled: signal(false)}));
OrigamiColorSwatchOptions.provideFactory(() => ({color: signal<OrigamiColor | null>(null)}));
// @ts-expect-error a field factory must supply format [TS2741]
OrigamiColorFieldOptions.provideFactory(() => ({value: signal<OrigamiColor | null>(null), disabled: signal(false)}));
// @ts-expect-error a field's format is an OrigamiColorFormat [TS2322]
OrigamiColorFieldOptions.provideFactory(() => ({value: signal<OrigamiColor | null>(null), disabled: signal(false), format: signal<'cmyk'>('cmyk')}));
// @ts-expect-error the Input's id is a string, not optional [TS2322]
OrigamiColorFieldInputOptions.provideFactory(() => ({id: signal<string | undefined>(undefined)}));
// @ts-expect-error a swatch item's colour is an OrigamiColor, not text [TS2322]
OrigamiColorSwatchItemOptions.provideFactory(() => ({color: signal('#e11d48'), disabled: signal(false)}));
// @ts-expect-error a swatch item's colour is never null [TS2322]
OrigamiColorSwatchItemOptions.provideFactory(() => ({color: signal<OrigamiColor | null>(null), disabled: signal(false)}));
declare const colorFieldState: OrigamiColorFieldState;
declare const colorSwatchGroupState: OrigamiColorSwatchGroupState;
// @ts-expect-error State text is readonly [TS2339]
colorFieldState.text.set('#000');
// @ts-expect-error State value is readonly [TS2339]
colorSwatchGroupState.value.set(null);
const colorFieldText: string = colorFieldState.text();
const colorFieldInvalid: boolean = colorFieldState.invalid();
const colorFieldCommits: Observable<OrigamiColor | null> = colorFieldState.valueCommit;
const colorSwatchCommits: Observable<OrigamiColor | null> = colorSwatchGroupState.valueCommit;
void colorFieldText;
void colorFieldInvalid;
void colorFieldCommits;
void colorSwatchCommits;
// OrigamiColor is immutable: no public constructor and readonly space.
// @ts-expect-error OrigamiColor's constructor is private [TS2673]
new OrigamiColor('rgb', [0, 0, 0], 1);
declare const someColor: OrigamiColor;
// @ts-expect-error a colour's space is readonly [TS2540]
someColor.space = 'hsl';
const parsedColor: OrigamiColor | null = OrigamiColor.parse('#3366ff');
const colorText: string = someColor.toString();
void parsedColor;
void colorText;
void passwordVisible;
void passwordDisabled;
// Positive: whole Hover card factories, with a plain writable open and plain delays.
OrigamiHoverCardOptions.provideFactory(() => ({open: signal(false), disabled: signal(false), openDelay: signal(600), closeDelay: signal(300)}));
OrigamiHoverCardOptions.provideFactory(() => ({open: model(true), disabled: computed(() => false), openDelay: computed(() => 0), closeDelay: computed(() => 0)}));
OrigamiHoverCardContentOptions.provideFactory(() => ({id: signal('card'), side: signal<OrigamiHoverCardSide>('block-end'), align: signal<OrigamiHoverCardAlign>('start'), gap: signal(8)}));
// @ts-expect-error a Hover card factory must supply closeDelay [TS2741]
OrigamiHoverCardOptions.provideFactory(() => ({open: signal(false), disabled: signal(false), openDelay: signal(600)}));
// @ts-expect-error Hover card open is writable: intent and dismissal write it [TS2739]
OrigamiHoverCardOptions.provideFactory(() => ({open: computed(() => false), disabled: signal(false), openDelay: signal(600), closeDelay: signal(300)}));
// @ts-expect-error a Hover card delay is a number [TS2322]
OrigamiHoverCardOptions.provideFactory(() => ({open: signal(false), disabled: signal(false), openDelay: signal('600'), closeDelay: signal(300)}));
// @ts-expect-error a Hover card Content side is a logical side [TS2322]
OrigamiHoverCardContentOptions.provideFactory(() => ({id: signal('card'), side: signal('bottom' as const), align: signal<OrigamiHoverCardAlign>('start'), gap: signal(8)}));
declare const hoverCardState: OrigamiHoverCardState;
declare const hoverCardContentState: OrigamiHoverCardContentState;
// @ts-expect-error Hover card State open is readonly [TS2339]
hoverCardState.open.set(true);
// @ts-expect-error Hover card Content State open is readonly [TS2339]
hoverCardContentState.open.set(true);
const hoverCardOpen: boolean = hoverCardState.open();
const hoverCardDisabled: boolean = hoverCardState.disabled();
void hoverCardOpen;
void hoverCardDisabled;
// Positive: whole Autocomplete factories, with a plain writable value; side and align are the
// Popover's logical types.
OrigamiAutocompleteOptions.provideFactory(() => ({value: signal(''), disabled: signal(false), autoHighlight: signal(false)}));
OrigamiAutocompleteOptions.provideFactory(() => ({value: model('Ap'), disabled: computed(() => false), autoHighlight: computed(() => true)}));
OrigamiAutocompleteInputOptions.provideFactory(() => ({id: signal('search')}));
OrigamiAutocompleteContentOptions.provideFactory(() => ({id: signal('results'), side: signal<OrigamiPopoverSide>('block-start'), align: signal<OrigamiPopoverAlign>('end'), gap: signal(8)}));
OrigamiAutocompleteItemOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false), id: signal('apple')}));
// @ts-expect-error an Autocomplete factory must supply autoHighlight [TS2741]
OrigamiAutocompleteOptions.provideFactory(() => ({value: signal(''), disabled: signal(false)}));
// @ts-expect-error Autocomplete value is writable: typing and choosing write it [TS2739]
OrigamiAutocompleteOptions.provideFactory(() => ({value: computed(() => ''), disabled: signal(false), autoHighlight: signal(false)}));
// @ts-expect-error an Autocomplete Item value is text or null [TS2322]
OrigamiAutocompleteItemOptions.provideFactory(() => ({value: signal(1), disabled: signal(false), id: signal('one')}));
// @ts-expect-error an Autocomplete Content side is a logical side [TS2322]
OrigamiAutocompleteContentOptions.provideFactory(() => ({id: signal('results'), side: signal('bottom' as const), align: signal<OrigamiPopoverAlign>('start'), gap: signal(0)}));
declare const autocompleteState: OrigamiAutocompleteState;
declare const autocompleteItemState: OrigamiAutocompleteItemState;
// @ts-expect-error Autocomplete State open is a read-only request [TS2339]
autocompleteState.open.set(true);
// @ts-expect-error Autocomplete State value is readonly [TS2339]
autocompleteState.value.set('');
const autocompleteOpen: boolean = autocompleteState.open();
const autocompleteText: string = autocompleteState.value();
const autocompleteSubmitted: Observable<string> = autocompleteState.submitted;
const autocompleteItemActive: boolean = autocompleteItemState.active();
const autocompleteItemChosen: Observable<void> = autocompleteItemState.chosen;
void autocompleteOpen;
void autocompleteText;
void autocompleteSubmitted;
void autocompleteItemActive;
void autocompleteItemChosen;
// Positive: whole Navigation menu factories, with a plain writable value and plain delays.
OrigamiNavigationMenuOptions.provideFactory(() => ({value: signal<string | null>(null), openDelay: signal(200), closeDelay: signal(150)}));
OrigamiNavigationMenuOptions.provideFactory(() => ({value: model<string | null>('products'), openDelay: computed(() => 0), closeDelay: computed(() => 0)}));
OrigamiNavigationMenuItemOptions.provideFactory(() => ({value: signal('products'), disabled: computed(() => false)}));
OrigamiNavigationMenuTriggerOptions.provideFactory(() => ({id: signal('products-trigger'), focusableWhenDisabled: signal(false)}));
OrigamiNavigationMenuPanelOptions.provideFactory(() => ({id: computed(() => 'products-panel')}));
// @ts-expect-error a Navigation menu factory must supply closeDelay [TS2741]
OrigamiNavigationMenuOptions.provideFactory(() => ({value: signal<string | null>(null), openDelay: signal(200)}));
// @ts-expect-error Navigation menu value is writable: activation, intent and dismissal write it [TS2739]
OrigamiNavigationMenuOptions.provideFactory(() => ({value: computed<string | null>(() => null), openDelay: signal(200), closeDelay: signal(150)}));
// @ts-expect-error a Navigation menu delay is a number [TS2322]
OrigamiNavigationMenuOptions.provideFactory(() => ({value: signal<string | null>(null), openDelay: signal('200'), closeDelay: signal(150)}));
// @ts-expect-error a Navigation menu Item value is a string [TS2322]
OrigamiNavigationMenuItemOptions.provideFactory(() => ({value: signal(1), disabled: signal(false)}));
// @ts-expect-error a Navigation menu Trigger factory must supply focusableWhenDisabled [TS2741]
OrigamiNavigationMenuTriggerOptions.provideFactory(() => ({id: signal('products-trigger')}));
declare const navigationMenuState: OrigamiNavigationMenuState;
// @ts-expect-error Navigation menu State value is readonly [TS2339]
navigationMenuState.value.set(null);
const navigationMenuValue: string | null = navigationMenuState.value();
void navigationMenuValue;
// Positive: whole Carousel factories, with a plain writable value and plain signals.
OrigamiCarouselOptions.provideFactory(() => ({value: signal<string | null>(null), loop: signal(false), rotationInterval: signal<number | null>(null), roleDescription: signal('carousel'), slideRoleDescription: signal('slide')}));
OrigamiCarouselOptions.provideFactory(() => ({value: model<string | null>('a'), loop: computed(() => true), rotationInterval: computed(() => 5000), roleDescription: computed(() => 'Karussell'), slideRoleDescription: computed(() => 'Folie')}));
OrigamiCarouselSlideOptions.provideFactory(() => ({value: computed(() => 'a')}));
OrigamiCarouselPickerItemOptions.provideFactory(() => ({value: signal('a')}));
// @ts-expect-error a Carousel factory must supply slideRoleDescription [TS2741]
OrigamiCarouselOptions.provideFactory(() => ({value: signal<string | null>(null), loop: signal(false), rotationInterval: signal<number | null>(null), roleDescription: signal('carousel')}));
// @ts-expect-error Carousel value is writable: the controls and a swipe write it [TS2739]
OrigamiCarouselOptions.provideFactory(() => ({value: computed<string | null>(() => null), loop: signal(false), rotationInterval: signal<number | null>(null), roleDescription: signal('carousel'), slideRoleDescription: signal('slide')}));
// @ts-expect-error a Carousel rotationInterval is a number or null [TS2322]
OrigamiCarouselOptions.provideFactory(() => ({value: signal<string | null>(null), loop: signal(false), rotationInterval: signal('5000'), roleDescription: signal('carousel'), slideRoleDescription: signal('slide')}));
// @ts-expect-error a Carousel Slide value is a string [TS2322]
OrigamiCarouselSlideOptions.provideFactory(() => ({value: signal(1)}));
// @ts-expect-error a Carousel picker item value is a string [TS2322]
OrigamiCarouselPickerItemOptions.provideFactory(() => ({value: signal(1)}));
declare const carouselState: OrigamiCarouselState;
// @ts-expect-error Carousel State value is readonly [TS2339]
carouselState.value.set(null);
// @ts-expect-error Carousel State rotating is readonly [TS2339]
carouselState.rotating.set(false);
const carouselValue: string | null = carouselState.value();
const carouselIndex: number = carouselState.index();
void carouselValue;
void carouselIndex;
// Positive: whole query field factories typed by the consumer's suggestion; State is readonly.
interface LabelledSuggestion extends OrigamiQuerySuggestion { readonly label: string; }
OrigamiQueryFieldOptions.provideFactory<LabelledSuggestion>(() => ({query: signal(''), analysis: signal<OrigamiQueryAnalysis<LabelledSuggestion> | null>(null), disabled: signal(false)}));
OrigamiQueryFieldOptions.provideFactory<LabelledSuggestion>(() => ({query: signal('a'), analysis: computed((): OrigamiQueryAnalysis<LabelledSuggestion> => ({query: 'a', caret: 1, tokens: [{start: 0, end: 1, qualifier: {start: 0, end: 1}, error: 'x'}], suggestions: [{start: 0, end: 1, insert: 'b', label: 'B'}]})), disabled: computed(() => false)}));
OrigamiQueryFieldInputOptions.provideFactory(() => ({id: signal('query')}));
OrigamiQueryFieldContentOptions.provideFactory(() => ({id: signal('list'), side: signal<OrigamiPopoverSide>('block-end'), align: signal<OrigamiPopoverAlign>('start'), gap: signal(4)}));
OrigamiQueryFieldSuggestionOptions.provideFactory<LabelledSuggestion>(() => ({suggestion: signal({start: 0, end: 0, insert: '', label: ''})}));
// @ts-expect-error a query field factory must supply analysis
OrigamiQueryFieldOptions.provideFactory(() => ({query: signal(''), disabled: signal(false)}));
// @ts-expect-error a query field query is writable
OrigamiQueryFieldOptions.provideFactory(() => ({query: computed(() => ''), analysis: signal(null), disabled: signal(false)}));
// @ts-expect-error analysis offsets are numbers, never strings
OrigamiQueryFieldOptions.provideFactory(() => ({query: signal(''), analysis: signal<OrigamiQueryAnalysis | null>({query: '', caret: null, tokens: [{start: '0', end: 1}], suggestions: []}), disabled: signal(false)}));
// @ts-expect-error a suggestion needs its insert text
const missingInsert: OrigamiQuerySuggestion = {start: 0, end: 0};
void missingInsert;
// @ts-expect-error a row factory must supply its suggestion
OrigamiQueryFieldSuggestionOptions.provideFactory(() => ({}));
declare const queryState: OrigamiQueryFieldState<LabelledSuggestion>;
// @ts-expect-error query field State caret is readonly
queryState.caret.set(1);
// @ts-expect-error query field State query is readonly
queryState.query.set('');
const queryLabels: readonly LabelledSuggestion[] = queryState.suggestions();
const queryCaret: number | null = queryState.caret();
const queryTokens: readonly OrigamiQueryToken[] = queryState.tokens();
const querySegments: readonly OrigamiQuerySegment[] = queryState.segments();
const queryRange: OrigamiQueryRange | null = queryState.caretToken();
const querySearch: Observable<string> = queryState.search;
const queryCarets: Observable<number | null> = queryState.caretChange;
void queryLabels;
void queryCaret;
void queryTokens;
void querySegments;
void queryRange;
void querySearch;
void queryCarets;
// Positive: whole Avatar Image factories, with ordinary signals.
OrigamiAvatarImageOptions.provideFactory(() => ({src: signal<string | null>(null)}));
OrigamiAvatarImageOptions.provideFactory(() => ({src: computed(() => 'data:image/png;base64,')}));
// @ts-expect-error an Avatar Image factory must supply src
OrigamiAvatarImageOptions.provideFactory(() => ({}));
// @ts-expect-error an Avatar Image src is a string or null, never a number
OrigamiAvatarImageOptions.provideFactory(() => ({src: signal(1)}));
declare const avatarState: OrigamiAvatarState;
// @ts-expect-error Avatar State status is readonly
avatarState.status.set('loaded');
const avatarStatus: OrigamiAvatarStatus = avatarState.status();
// @ts-expect-error the Avatar status is one of four literals
const avatarUnknownStatus: OrigamiAvatarStatus = 'pending';
void avatarStatus;
void avatarUnknownStatus;
// Positive: whole ScrollArea factories, with ordinary signals.
OrigamiScrollAreaOptions.provideFactory(() => ({hideDelay: signal(300)}));
OrigamiScrollAreaOptions.provideFactory(() => ({hideDelay: computed(() => 600)}));
OrigamiScrollAreaScrollbarOptions.provideFactory(() => ({orientation: signal<OrigamiScrollAreaOrientation>('horizontal')}));
// @ts-expect-error a ScrollArea factory must supply hideDelay
OrigamiScrollAreaOptions.provideFactory(() => ({}));
// @ts-expect-error a ScrollArea Scrollbar orientation is vertical or horizontal
OrigamiScrollAreaScrollbarOptions.provideFactory(() => ({orientation: signal<'diagonal'>('diagonal')}));
declare const scrollAreaState: OrigamiScrollAreaState;
// @ts-expect-error ScrollArea State overflowX is readonly
scrollAreaState.overflowX.set(true);
// @ts-expect-error ScrollArea State active is readonly
scrollAreaState.active.set(true);
const scrollAreaOverflowY: boolean = scrollAreaState.overflowY();
// @ts-expect-error the orientation is one of two literals
const scrollAreaDiagonal: OrigamiScrollAreaOrientation = 'diagonal';
void scrollAreaOverflowY;
void scrollAreaDiagonal;
// Positive: whole date picker factories, with ordinary signals.
OrigamiDatePickerOptions.provideFactory(() => ({value: signal<string | null>(null), open: signal(false), disabled: computed(() => false), readonly: signal(false), locale: signal('en-GB')}));
OrigamiDatePickerTriggerOptions.provideFactory(() => ({id: signal('valid-from'), disabled: signal(false), focusableWhenDisabled: computed(() => false)}));
OrigamiDatePickerContentOptions.provideFactory(() => ({id: signal('valid-from-calendar'), side: signal<OrigamiPopoverSide>('block-end'), align: signal<OrigamiPopoverAlign>('end'), gap: signal(4)}));
// @ts-expect-error date picker value must be writable
OrigamiDatePickerOptions.provideFactory(() => ({value: computed<string | null>(() => null), open: signal(false), disabled: signal(false), readonly: signal(false), locale: signal('en-US')}));
// @ts-expect-error date picker value is a string day, never a Date
OrigamiDatePickerOptions.provideFactory(() => ({value: signal<Date | null>(null), open: signal(false), disabled: signal(false), readonly: signal(false), locale: signal('en-US')}));
// @ts-expect-error a date picker factory must supply readonly
OrigamiDatePickerOptions.provideFactory(() => ({value: signal<string | null>(null), open: signal(false), disabled: signal(false), locale: signal('en-US')}));
// @ts-expect-error a date picker Trigger factory must supply disabled
OrigamiDatePickerTriggerOptions.provideFactory(() => ({id: signal('valid-from'), focusableWhenDisabled: signal(false)}));
// @ts-expect-error a date picker Trigger factory must supply focusableWhenDisabled
OrigamiDatePickerTriggerOptions.provideFactory(() => ({id: signal('valid-from'), disabled: signal(false)}));
// @ts-expect-error date picker Content side is a logical side, not any string
OrigamiDatePickerContentOptions.provideFactory(() => ({id: signal('c'), side: signal('below'), align: signal<OrigamiPopoverAlign>('start'), gap: signal(0)}));
declare const datePickerState: OrigamiDatePickerState;
// @ts-expect-error date picker State value is readonly
datePickerState.value.set('2026-10-27');
// @ts-expect-error date picker State open is readonly
datePickerState.open.set(true);
const datePickerPart: OrigamiDateFieldPart | undefined = datePickerState.segments()[0];
void datePickerPart;
// Positive: whole several-days, range and month picker factories, with ordinary signals.
OrigamiDatePickerMultipleOptions.provideFactory(() => ({value: signal<readonly string[]>([]), open: signal(false), disabled: computed(() => false), readonly: signal(false)}));
OrigamiDatePickerRangeOptions.provideFactory(() => ({value: signal<OrigamiDateRange | null>(null), open: signal(false), disabled: signal(false), readonly: signal(false)}));
OrigamiMonthPickerOptions.provideFactory(() => ({value: signal<string | null>('2026-10'), open: signal(false), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error a several-days picker value is an array of days, not one day
OrigamiDatePickerMultipleOptions.provideFactory(() => ({value: signal<string | null>(null), open: signal(false), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error a range picker value is a range, never half of one
OrigamiDatePickerRangeOptions.provideFactory(() => ({value: signal<{ start: string } | null>(null), open: signal(false), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error a month picker value must be writable
OrigamiMonthPickerOptions.provideFactory(() => ({value: computed<string | null>(() => null), open: signal(false), disabled: signal(false), readonly: signal(false)}));
// @ts-expect-error a month picker factory must supply open
OrigamiMonthPickerOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false), readonly: signal(false)}));
declare const datePickerMultipleState: OrigamiDatePickerMultipleState;
declare const datePickerRangeState: OrigamiDatePickerRangeState;
declare const monthPickerState: OrigamiMonthPickerState;
const pickedDays: readonly string[] = datePickerMultipleState.value();
const pickedRange: OrigamiDateRange | null = datePickerRangeState.value();
const pickedMonth: string | null = monthPickerState.value();
void pickedDays;
void pickedRange;
void pickedMonth;
// @ts-expect-error several-days picker State value is readonly
datePickerMultipleState.value.set([]);
// @ts-expect-error range picker State open is readonly
datePickerRangeState.open.set(true);
// @ts-expect-error the month picker has no date field segments
monthPickerState.segments();
// Positive: a whole date-time picker factory, with ordinary signals.
OrigamiDateTimePickerOptions.provideFactory(() => ({value: signal<string | null>('2026-10-27T09:30'), open: signal(false), disabled: computed(() => false), readonly: signal(false), locale: signal('en-GB'), precision: signal<'minute' | 'second'>('second'), hourCycle: signal<12 | 24 | null>(null)}));
// @ts-expect-error a date-time picker factory must supply precision and hourCycle
OrigamiDateTimePickerOptions.provideFactory(() => ({value: signal<string | null>(null), open: signal(false), disabled: signal(false), readonly: signal(false), locale: signal('en-US')}));
// @ts-expect-error date-time picker precision is minute or second, not any string
OrigamiDateTimePickerOptions.provideFactory(() => ({value: signal<string | null>(null), open: signal(false), disabled: signal(false), readonly: signal(false), locale: signal('en-US'), precision: signal('hour'), hourCycle: signal<12 | 24 | null>(null)}));
// @ts-expect-error date-time picker value must be writable
OrigamiDateTimePickerOptions.provideFactory(() => ({value: computed<string | null>(() => null), open: signal(false), disabled: signal(false), readonly: signal(false), locale: signal('en-US'), precision: signal<'minute' | 'second'>('minute'), hourCycle: signal<12 | 24 | null>(null)}));
declare const dateTimePickerState: OrigamiDateTimePickerState;
const pickedDateTime: string | null = dateTimePickerState.value();
const dateTimePickerPart: OrigamiDateFieldPart | undefined = dateTimePickerState.segments()[0];
void pickedDateTime;
void dateTimePickerPart;
// @ts-expect-error date-time picker State value is readonly
dateTimePickerState.value.set('2026-10-27T09:30');
// Positive: whole Menu factories, with ordinary signals.
OrigamiMenuOptions.provideFactory(() => ({open: signal(false), disabled: computed(() => false)}));
OrigamiMenuTriggerOptions.provideFactory(() => ({id: signal('actions'), disabled: signal(false), focusableWhenDisabled: signal(false)}));
// @ts-expect-error a Menu Trigger factory, also ogMenubarTrigger's, must supply focusableWhenDisabled
OrigamiMenuTriggerOptions.provideFactory(() => ({id: signal('file'), disabled: signal(false)}));
OrigamiMenuItemOptions.provideFactory(() => ({disabled: signal(false), label: signal<string | null>('Delete')}));
OrigamiMenuLinkOptions.provideFactory(() => ({label: signal<string | null>(null)}));
OrigamiMenuGroupLabelOptions.provideFactory(() => ({id: signal('sort-label')}));
// @ts-expect-error Menu open must be writable
OrigamiMenuOptions.provideFactory(() => ({open: computed(() => false), disabled: signal(false)}));
// @ts-expect-error a Menu factory must supply disabled
OrigamiMenuOptions.provideFactory(() => ({open: signal(false)}));
// @ts-expect-error a Menu Content factory must supply gap
OrigamiMenuContentOptions.provideFactory(() => ({id: signal('menu'), side: signal<OrigamiPopoverSide>('block-end'), align: signal<OrigamiPopoverAlign>('start')}));
// @ts-expect-error a Menu item factory must supply label
OrigamiMenuItemOptions.provideFactory(() => ({disabled: signal(false)}));
// @ts-expect-error a Menu link has no disabled; its label is a string or null
OrigamiMenuLinkOptions.provideFactory(() => ({label: signal(false)}));
declare const menuState: OrigamiMenuState;
// @ts-expect-error Menu State open is readonly
menuState.open.set(true);
declare const menuItemState: OrigamiMenuItemState;
// @ts-expect-error Menu item State disabled is readonly
menuItemState.disabled.set(true);
menuItemState.select.subscribe(() => {});
// Positive: whole checkable factories, with ordinary signals.
OrigamiMenuCheckboxItemOptions.provideFactory(() => ({checked: signal(false), disabled: signal(false), label: signal<string | null>(null)}));
OrigamiMenuRadioGroupOptions.provideFactory(() => ({value: signal<string | null>('compact')}));
OrigamiMenuRadioItemOptions.provideFactory(() => ({value: signal('compact'), disabled: computed(() => false), label: signal<string | null>('Compact')}));
// @ts-expect-error a Menu checkbox item's checked must be writable
OrigamiMenuCheckboxItemOptions.provideFactory(() => ({checked: computed(() => false), disabled: signal(false), label: signal<string | null>(null)}));
// @ts-expect-error a Menu checkbox item factory must supply label
OrigamiMenuCheckboxItemOptions.provideFactory(() => ({checked: signal(false), disabled: signal(false)}));
// @ts-expect-error a Menu radio group's value must be writable
OrigamiMenuRadioGroupOptions.provideFactory(() => ({value: computed<string | null>(() => null)}));
// @ts-expect-error a Menu radio group's value is a string or null
OrigamiMenuRadioGroupOptions.provideFactory(() => ({value: signal<number | null>(1)}));
// @ts-expect-error a Menu radio item's value is a string
OrigamiMenuRadioItemOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false), label: signal<string | null>(null)}));
declare const menuCheckboxItemState: OrigamiMenuCheckboxItemState;
// @ts-expect-error Menu checkbox item State checked is readonly
menuCheckboxItemState.checked.set(true);
menuCheckboxItemState.select.subscribe(() => {});
declare const menuRadioItemState: OrigamiMenuRadioItemState;
const menuRadioChecked: boolean = menuRadioItemState.checked();
void menuRadioChecked;
// @ts-expect-error Menu radio item State disabled is readonly
menuRadioItemState.disabled.set(true);
// Positive: whole submenu factories, with ordinary signals.
OrigamiMenuSubOptions.provideFactory(() => ({open: signal(false), disabled: computed(() => false)}));
OrigamiMenuSubTriggerOptions.provideFactory(() => ({id: signal('move'), disabled: signal(false), label: signal<string | null>('Move')}));
// @ts-expect-error a Menu Sub's open must be writable
OrigamiMenuSubOptions.provideFactory(() => ({open: computed(() => false), disabled: signal(false)}));
// @ts-expect-error a Menu sub-trigger factory must supply label
OrigamiMenuSubTriggerOptions.provideFactory(() => ({id: signal('move'), disabled: signal(false)}));
// @ts-expect-error a Menu sub-trigger's label is a string or null
OrigamiMenuSubTriggerOptions.provideFactory(() => ({id: signal('move'), disabled: signal(false), label: signal(false)}));
declare const monthCalendarState: OrigamiMonthCalendarState;
const monthCalendarView: 'months' | 'years' = monthCalendarState.view();
const monthCalendarValue: string | null = monthCalendarState.value();
void monthCalendarView;
void monthCalendarValue;
// @ts-expect-error month Calendar State value is readonly
monthCalendarState.value.set('2026-10');
// @ts-expect-error month Calendar State has no weeks
void monthCalendarState.weeks;
// Positive: whole multiple and range Calendar factories.
OrigamiCalendarMultipleOptions.provideFactory(() => ({value: signal<readonly string[]>([]), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
OrigamiCalendarRangeOptions.provideFactory(() => ({value: signal<OrigamiDateRange | null>({ start: '2026-10-01', end: '2026-10-05' }), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error multiple Calendar value is an array of days, not one day
OrigamiCalendarMultipleOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error multiple Calendar value must be writable
OrigamiCalendarMultipleOptions.provideFactory(() => ({value: computed<readonly string[]>(() => []), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error range Calendar value is a range, not one day
OrigamiCalendarRangeOptions.provideFactory(() => ({value: signal<string | null>(null), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), readonly: signal(false), selectedDescription: signal('')}));
// @ts-expect-error a range has both ends
const halfRange: OrigamiDateRange = { start: '2026-10-01' };
void halfRange;
// @ts-expect-error a range Calendar factory must supply readonly
OrigamiCalendarRangeOptions.provideFactory(() => ({value: signal<OrigamiDateRange | null>(null), month: signal<string | null>(null), view: signal<'days' | 'months' | 'years'>('days'), minDate: signal<string | null>(null), maxDate: signal<string | null>(null), dateDisabled: signal(() => false), weekStart: signal(null), locale: signal('en-US'), today: signal('2026-10-27'), fixedWeeks: signal(false), columns: signal(3), disabled: signal(false), selectedDescription: signal('')}));
declare const calendarMultipleState: OrigamiCalendarMultipleState;
const calendarDays: readonly string[] = calendarMultipleState.value();
void calendarDays;
// @ts-expect-error multiple Calendar State value is readonly
calendarMultipleState.value.set([]);
declare const calendarRangeState: OrigamiCalendarRangeState;
const calendarRange: OrigamiDateRange | null = calendarRangeState.value();
const calendarAnchor: string | null = calendarRangeState.anchor();
void calendarRange;
void calendarAnchor;
// @ts-expect-error range Calendar State anchor is readonly
calendarRangeState.anchor.set(null);
// @ts-expect-error a range is readonly
calendarRange!.start = '2026-10-01';
// @ts-expect-error RadioGroup value must be writable
OrigamiRadioGroupOptions.provideFactory(() => ({value: computed<string | null>(() => null), disabled: signal(false)}));
// @ts-expect-error RadioGroup value is a nullable string
OrigamiRadioGroupOptions.provideFactory(() => ({value: signal(1), disabled: signal(false)}));
// @ts-expect-error a RadioGroup factory must supply disabled
OrigamiRadioGroupOptions.provideFactory(() => ({value: signal<string | null>(null)}));
// @ts-expect-error a RadioGroup Item factory must supply disabled
OrigamiRadioGroupItemOptions.provideFactory(() => ({value: signal('express'), focusableWhenDisabled: signal(false)}));
// @ts-expect-error a RadioGroup Item factory must supply focusableWhenDisabled
OrigamiRadioGroupItemOptions.provideFactory(() => ({value: signal('express'), disabled: signal(false)}));
class WrongPresent { readonly present = signal(1); }
class WrongRoot { readonly expanded = signal(1); readonly disabled = signal(false); readonly hiding = signal<OrigamiCollapsibleHiding>('hidden'); }
class WrongIdentity { readonly id = signal(7); }
class WrongToggle { readonly checked = signal(1); readonly disabled = signal(false); readonly focusableWhenDisabled = signal(false); readonly id = signal('bold'); }
class WrongTabsTrigger { readonly value = signal(1); readonly id = signal('tab'); readonly disabled = signal(false); readonly focusableWhenDisabled = signal(false); }
class WrongAccordionItem { readonly value = signal('billing'); readonly disabled = signal('no'); readonly hiding = signal<OrigamiCollapsibleHiding>('hidden'); }
class WrongToggleGroupItem { readonly value = signal(1); readonly disabled = signal(false); readonly focusableWhenDisabled = signal(false); readonly id = signal('bold'); }
class WrongButton { readonly disabled = signal(false); readonly focusableWhenDisabled = signal('no'); }
class WrongRadioGroupItem { readonly value = signal(1); readonly disabled = signal(false); readonly focusableWhenDisabled = signal(false); }
class WrongBooleanControl { readonly checked = signal(1); readonly disabled = signal(false); readonly focusableWhenDisabled = signal(false); readonly id = signal('terms'); }
class WrongCheckboxControl { readonly mixed = signal(false); readonly checked = signal(1); readonly disabled = signal(false); readonly focusableWhenDisabled = signal(false); readonly id = signal('terms'); }
class WrongTooltip { readonly open = signal(false); readonly disabled = signal(false); readonly openDelay = signal('fast'); }
// @ts-expect-error incompatible existing Presence class
OrigamiPresenceOptions.provideExisting(() => WrongPresent);
// @ts-expect-error incompatible existing Collapsible root class
OrigamiCollapsibleOptions.provideExisting(() => WrongRoot);
// @ts-expect-error incompatible existing Collapsible Trigger class
OrigamiCollapsibleTriggerOptions.provideExisting(() => WrongIdentity);
// @ts-expect-error incompatible existing Collapsible Panel class
OrigamiCollapsiblePanelOptions.provideExisting(() => WrongIdentity);
// @ts-expect-error incompatible existing Accordion Item class
OrigamiAccordionItemOptions.provideExisting(() => WrongAccordionItem);
// @ts-expect-error incompatible existing Toggle class
OrigamiToggleOptions.provideExisting(() => WrongToggle);
// @ts-expect-error incompatible existing Tabs Trigger class
OrigamiTabsTriggerOptions.provideExisting(() => WrongTabsTrigger);
// @ts-expect-error incompatible existing ToggleGroup Item class
OrigamiToggleGroupItemOptions.provideExisting(() => WrongToggleGroupItem);
// @ts-expect-error incompatible existing Button class
OrigamiButtonOptions.provideExisting(() => WrongButton);
// @ts-expect-error incompatible existing RadioGroup Item class
OrigamiRadioGroupItemOptions.provideExisting(() => WrongRadioGroupItem);
// @ts-expect-error incompatible existing Tooltip root class
OrigamiTooltipOptions.provideExisting(() => WrongTooltip);
// @ts-expect-error incompatible existing Checkbox class
OrigamiCheckboxOptions.provideExisting(() => WrongCheckboxControl);
// @ts-expect-error incompatible existing Switch class
OrigamiSwitchOptions.provideExisting(() => WrongBooleanControl);
// @ts-expect-error incompatible existing AlertDialog class
OrigamiAlertDialogOptions.provideExisting(() => WrongIdentity);
// @ts-expect-error incompatible existing Select Trigger class
OrigamiSelectTriggerOptions.provideExisting(() => WrongIdentity);
// @ts-expect-error incompatible existing Dialog Title class
OrigamiDialogTitleOptions.provideExisting(() => WrongIdentity);
// @ts-expect-error incompatible existing Dialog Trigger class
OrigamiDialogTriggerOptions.provideExisting(() => WrongIdentity);
// @ts-expect-error incompatible existing Field Description class
OrigamiFieldDescriptionOptions.provideExisting(() => WrongIdentity);
// @ts-expect-error incompatible existing Field Error class
OrigamiFieldErrorOptions.provideExisting(() => WrongIdentity);
// Positive: complete factories and abstract existing classes return one ordinary Provider.
abstract class AbstractCollapsible {
  abstract readonly expanded: WritableSignal<boolean>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly hiding: Signal<OrigamiCollapsibleHiding>;
}
abstract class AbstractCollectionItem {
  abstract readonly value: Signal<string>;
}
abstract class AbstractAccordion {
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractAccordionSingle {
  abstract readonly value: WritableSignal<string | null>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly collapsible: Signal<boolean>;
}
abstract class AbstractAccordionMultiple {
  abstract readonly value: WritableSignal<readonly string[]>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractAccordionItem {
  abstract readonly value: Signal<string>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly hiding: Signal<OrigamiCollapsibleHiding>;
}
abstract class AbstractIdentity {
  abstract readonly id: Signal<string>;
}
abstract class AbstractAccordionTrigger {
  abstract readonly id: Signal<string>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
}
abstract class AbstractPopoverTrigger {
  abstract readonly id: Signal<string>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
}
abstract class AbstractPopover {
  abstract readonly open: WritableSignal<boolean>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly dismissible: Signal<boolean>;
}
abstract class AbstractToggle {
  abstract readonly checked: WritableSignal<boolean>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
  abstract readonly id: Signal<string>;
}
abstract class AbstractTabs {
  abstract readonly value: WritableSignal<string | null>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly orientation: Signal<OrigamiTabsOrientation>;
  abstract readonly activation: Signal<OrigamiTabsActivation>;
}
abstract class AbstractTabsPart {
  abstract readonly value: Signal<string>;
  abstract readonly id: Signal<string>;
}
abstract class AbstractToggleGroupSingle {
  abstract readonly value: WritableSignal<string | null>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly orientation: Signal<OrigamiToggleGroupOrientation>;
  abstract readonly deselectable: Signal<boolean>;
}
abstract class AbstractToggleGroupItem {
  abstract readonly value: Signal<string>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
  abstract readonly id: Signal<string>;
}
abstract class AbstractToolbar {
  abstract readonly orientation: Signal<OrigamiToolbarOrientation>;
}
abstract class AbstractButton {
  abstract readonly disabled: Signal<boolean>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
}
abstract class AbstractRadioGroup {
  abstract readonly value: WritableSignal<string | null>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractTooltip {
  abstract readonly open: WritableSignal<boolean>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly openDelay: Signal<number>;
}
abstract class AbstractTooltipContent {
  abstract readonly id: Signal<string>;
  abstract readonly side: Signal<OrigamiTooltipSide>;
  abstract readonly align: Signal<OrigamiTooltipAlign>;
  abstract readonly gap: Signal<number>;
}
abstract class AbstractBooleanControl {
  abstract readonly checked: WritableSignal<boolean>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
  abstract readonly id: Signal<string>;
}
abstract class AbstractCheckboxControl {
  abstract readonly checked: WritableSignal<boolean>;
  abstract readonly mixed: WritableSignal<boolean>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
  abstract readonly id: Signal<string>;
}
abstract class AbstractSelect {
  abstract readonly value: WritableSignal<boolean | null>;
  abstract readonly open: WritableSignal<boolean>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractSelectMultiple {
  abstract readonly value: WritableSignal<readonly string[]>;
  abstract readonly open: WritableSignal<boolean>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractCombobox {
  abstract readonly value: WritableSignal<string | null>;
  abstract readonly query: WritableSignal<string>;
  abstract readonly open: WritableSignal<boolean>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractComboboxMultiple {
  abstract readonly value: WritableSignal<readonly string[]>;
  abstract readonly query: WritableSignal<string>;
  abstract readonly open: WritableSignal<boolean>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractComboboxChip {
  abstract readonly value: Signal<string>;
}
abstract class AbstractSelectOption {
  abstract readonly value: Signal<boolean>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly label: Signal<string | null>;
  abstract readonly id: Signal<string>;
}
abstract class AbstractRadioGroupItem {
  abstract readonly value: Signal<string>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
}
abstract class AbstractToastRegion {
  abstract readonly toaster: Signal<TypedToasts>;
  abstract readonly duration: Signal<number>;
  abstract readonly limit: Signal<number>;
}
abstract class AbstractToast {
  abstract readonly toast: Signal<OrigamiToastRecord<TypedToast>>;
}
abstract class AbstractSlider {
  abstract readonly value: WritableSignal<number>;
  abstract readonly min: Signal<number | undefined>;
  abstract readonly max: Signal<number | undefined>;
  abstract readonly step: Signal<number>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly orientation: Signal<OrigamiSliderOrientation>;
}
abstract class AbstractSliderMultiple {
  abstract readonly value: WritableSignal<readonly number[]>;
  abstract readonly minValue: Signal<number>;
  abstract readonly maxValue: Signal<number>;
  abstract readonly step: Signal<number>;
  abstract readonly minStepsBetweenThumbs: Signal<number>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly orientation: Signal<OrigamiSliderOrientation>;
}
abstract class AbstractOtpField {
  abstract readonly value: WritableSignal<string>;
  abstract readonly length: Signal<number>;
  abstract readonly mask: Signal<boolean>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly readonly: Signal<boolean>;
}
abstract class AbstractNumberField {
  abstract readonly value: WritableSignal<number | null>;
  abstract readonly locale: Signal<string>;
  abstract readonly min: Signal<number | undefined>;
  abstract readonly max: Signal<number | undefined>;
  abstract readonly step: Signal<number>;
  abstract readonly minimumFractionDigits: Signal<number | null>;
  abstract readonly maximumFractionDigits: Signal<number | null>;
  abstract readonly useGrouping: Signal<boolean>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly readonly: Signal<boolean>;
}
abstract class AbstractFileField {
  abstract readonly value: WritableSignal<File | null>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractProgress {
  abstract readonly value: Signal<number | null>;
  abstract readonly max: Signal<number>;
  abstract readonly valueText: Signal<string | null>;
}
abstract class AbstractQueryField {
  abstract readonly query: WritableSignal<string>;
  abstract readonly analysis: Signal<OrigamiQueryAnalysis | null>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractPagination {
  abstract readonly page: WritableSignal<number>;
  abstract readonly total: Signal<number>;
  abstract readonly pageSize: Signal<number>;
  abstract readonly siblings: Signal<number>;
  abstract readonly boundaries: Signal<number>;
}
abstract class AbstractPaginationItem {
  abstract readonly page: Signal<number>;
}
abstract class AbstractStepper {
  abstract readonly value: WritableSignal<string | null>;
  abstract readonly linear: Signal<boolean>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractStepperStep {
  abstract readonly value: Signal<string>;
  abstract readonly field: Signal<FieldTree<unknown> | undefined>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractStepperTrigger {
  abstract readonly value: Signal<string>;
  abstract readonly id: Signal<string>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
}
abstract class AbstractTocLink {
  abstract readonly heading: Signal<string>;
}
abstract class AbstractSort {
  abstract readonly sort: WritableSignal<OrigamiSortDescriptor | null>;
  abstract readonly start: Signal<OrigamiSortDirection>;
  abstract readonly clearable: Signal<boolean>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractSortHeader {
  abstract readonly column: Signal<string>;
}
abstract class AbstractFieldset {
  abstract readonly field: Signal<FieldTree<unknown> | undefined>;
}
abstract class AbstractCheckboxGroup {
  abstract readonly value: WritableSignal<readonly string[]>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractCheckboxGroupItem {
  abstract readonly value: Signal<string>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
  abstract readonly id: Signal<string>;
}
abstract class AbstractCheckboxGroupParent {
  abstract readonly disabled: Signal<boolean>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
  abstract readonly id: Signal<string>;
}
abstract class AbstractPasswordField {
  abstract readonly visible: WritableSignal<boolean>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractRating {
  abstract readonly value: WritableSignal<number | null>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly clearable: Signal<boolean>;
}
abstract class AbstractRatingItem {
  abstract readonly value: Signal<number>;
}
abstract class AbstractSplitter {
  abstract readonly layout: WritableSignal<OrigamiSplitterLayout>;
  abstract readonly orientation: Signal<OrigamiSplitterOrientation>;
  abstract readonly keyboardStep: Signal<number>;
}
abstract class AbstractSplitterPanel {
  abstract readonly id: Signal<string>;
  abstract readonly value: Signal<string | undefined>;
  abstract readonly defaultSize: Signal<number>;
  abstract readonly min: Signal<number>;
  abstract readonly max: Signal<number>;
  abstract readonly collapsible: Signal<boolean>;
  abstract readonly collapsedSize: Signal<number>;
}
abstract class AbstractSplitterHandle {
  abstract readonly primary: Signal<OrigamiSplitterHandlePrimary>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractReorderList {
  abstract readonly value: WritableSignal<readonly string[]>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly messages: Signal<OrigamiReorderMessages>;
}
abstract class AbstractReorderMove {
  abstract readonly direction: Signal<OrigamiReorderDirection>;
}
abstract class AbstractReorderItem {
  abstract readonly value: Signal<number>;
  abstract readonly label: Signal<string | null>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractHoverCard {
  abstract readonly open: WritableSignal<boolean>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly openDelay: Signal<number>;
  abstract readonly closeDelay: Signal<number>;
}
abstract class AbstractTreeSingle {
  abstract readonly value: WritableSignal<string | null>;
  abstract readonly expanded: WritableSignal<readonly string[]>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractTreeMultiple {
  abstract readonly value: WritableSignal<readonly string[]>;
  abstract readonly expanded: WritableSignal<readonly string[]>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractTreeItem {
  abstract readonly value: Signal<string>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
  abstract readonly label: Signal<string | null>;
  abstract readonly hiding: Signal<'hidden' | 'until-found'>;
}
abstract class AbstractAutocomplete {
  abstract readonly value: WritableSignal<string>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly autoHighlight: Signal<boolean>;
}
abstract class AbstractAutocompleteItem {
  abstract readonly value: Signal<string | null>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly id: Signal<string>;
}
abstract class AbstractNavigationMenu {
  abstract readonly value: WritableSignal<string | null>;
  abstract readonly openDelay: Signal<number>;
  abstract readonly closeDelay: Signal<number>;
}
abstract class AbstractNavigationMenuItem {
  abstract readonly value: Signal<string>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractNavigationMenuTrigger {
  abstract readonly id: Signal<string>;
  abstract readonly focusableWhenDisabled: Signal<boolean>;
}
abstract class AbstractNavigationMenuPanel {
  abstract readonly id: Signal<string>;
}
abstract class AbstractColorPicker {
  abstract readonly value: WritableSignal<OrigamiColor | null>;
  abstract readonly disabled: Signal<boolean>;
}
abstract class AbstractColorSlider {
  abstract readonly value: WritableSignal<OrigamiColor | null>;
  abstract readonly disabled: Signal<boolean>;
  abstract readonly channel: Signal<OrigamiColorChannel>;
  abstract readonly space: Signal<OrigamiColorSpace | undefined>;
  abstract readonly orientation: Signal<'horizontal' | 'vertical'>;
  abstract readonly valueText: Signal<OrigamiColorValueText | undefined>;
}
abstract class AbstractCarousel {
  abstract readonly value: WritableSignal<string | null>;
  abstract readonly loop: Signal<boolean>;
  abstract readonly rotationInterval: Signal<number | null>;
  abstract readonly roleDescription: Signal<string>;
  abstract readonly slideRoleDescription: Signal<string>;
}
abstract class AbstractCarouselSlide {
  abstract readonly value: Signal<string>;
}
abstract class AbstractMeter {
  abstract readonly value: Signal<number>;
  abstract readonly min: Signal<number>;
  abstract readonly max: Signal<number>;
  abstract readonly valueText: Signal<string | null>;
}
abstract class AbstractAvatarImage {
  abstract readonly src: Signal<string | null>;
}
abstract class AbstractScrollArea {
  abstract readonly hideDelay: Signal<number>;
}
abstract class AbstractScrollAreaScrollbar {
  abstract readonly orientation: Signal<OrigamiScrollAreaOrientation>;
}
export const providers: Provider[] = [
  OrigamiPresenceOptions.provideFactory(() => ({present: signal(true)})),
  OrigamiCollapsibleOptions.provideFactory(() => ({expanded: signal(true), disabled: signal(false), hiding: signal<OrigamiCollapsibleHiding>('hidden')})),
  OrigamiCollapsibleOptions.provideExisting(() => AbstractCollapsible),
  OrigamiCollapsibleTriggerOptions.provideFactory(() => ({id: signal('trigger'), disabled: computed(() => false), focusableWhenDisabled: signal(true)})),
  OrigamiCollectionItemOptions.provideFactory(() => ({value: signal('item')})),
  OrigamiCollectionItemOptions.provideExisting(() => AbstractCollectionItem),
  OrigamiAccordionOptions.provideFactory(() => ({disabled: signal(false)})),
  OrigamiAccordionOptions.provideExisting(() => AbstractAccordion),
  OrigamiAccordionSingleOptions.provideFactory(() => ({value: signal<string | null>(null), disabled: signal(false), collapsible: signal(true)})),
  OrigamiAccordionSingleOptions.provideExisting(() => AbstractAccordionSingle),
  OrigamiAccordionMultipleOptions.provideFactory(() => ({value: signal<readonly string[]>([]), disabled: signal(false)})),
  OrigamiAccordionMultipleOptions.provideExisting(() => AbstractAccordionMultiple),
  OrigamiAccordionItemOptions.provideFactory(() => ({value: signal('billing'), disabled: computed(() => false), hiding: signal<OrigamiCollapsibleHiding>('until-found')})),
  OrigamiAccordionItemOptions.provideExisting(() => AbstractAccordionItem),
  OrigamiAccordionTriggerOptions.provideFactory(() => ({id: signal('trigger'), focusableWhenDisabled: computed(() => false)})),
  OrigamiAccordionTriggerOptions.provideExisting(() => AbstractAccordionTrigger),
  OrigamiAccordionPanelOptions.provideFactory(() => ({id: signal('panel')})),
  OrigamiAccordionPanelOptions.provideExisting(() => AbstractIdentity),
  OrigamiPopoverOptions.provideExisting(() => AbstractPopover),
  OrigamiPopoverOptions.provideFactory(() => ({open: signal(false), disabled: signal(false), dismissible: signal(true)})),
  OrigamiPopoverTriggerOptions.provideFactory(() => ({id: signal('trigger'), disabled: computed(() => false), focusableWhenDisabled: signal(true)})),
  OrigamiPopoverTriggerOptions.provideExisting(() => AbstractPopoverTrigger),
  OrigamiPopoverAnchorOptions.provideFactory(() => ({id: signal('anchor')})),
  OrigamiToggleOptions.provideFactory(() => ({checked: signal(false), disabled: computed(() => false), focusableWhenDisabled: signal(false), id: computed(() => 'bold')})),
  OrigamiToggleOptions.provideExisting(() => AbstractToggle),
  OrigamiTabsOptions.provideFactory(() => ({value: signal<string | null>('billing'), disabled: computed(() => false), orientation: signal<OrigamiTabsOrientation>('vertical'), activation: signal<OrigamiTabsActivation>('manual')})),
  OrigamiTabsOptions.provideExisting(() => AbstractTabs),
  OrigamiTabsTriggerOptions.provideFactory(() => ({value: signal('billing'), id: signal('billing-tab'), disabled: computed(() => false), focusableWhenDisabled: signal(false)})),
  OrigamiTabsPanelOptions.provideFactory(() => ({value: signal('billing'), id: signal('billing-panel')})),
  OrigamiTabsPanelOptions.provideExisting(() => AbstractTabsPart),
  OrigamiToggleGroupSingleOptions.provideFactory(() => ({value: signal<string | null>('start'), disabled: computed(() => false), orientation: signal<OrigamiToggleGroupOrientation>('vertical'), deselectable: signal(true)})),
  OrigamiToggleGroupSingleOptions.provideExisting(() => AbstractToggleGroupSingle),
  OrigamiToggleGroupMultipleOptions.provideFactory(() => ({value: signal<readonly string[]>(['bold']), disabled: signal(false), orientation: signal<OrigamiToggleGroupOrientation>('horizontal')})),
  OrigamiToggleGroupItemOptions.provideFactory(() => ({value: signal('bold'), disabled: computed(() => false), focusableWhenDisabled: signal(false), id: computed(() => 'bold')})),
  OrigamiToggleGroupItemOptions.provideExisting(() => AbstractToggleGroupItem),
  OrigamiToolbarOptions.provideFactory(() => ({orientation: signal<OrigamiToolbarOrientation>('vertical')})),
  OrigamiToolbarOptions.provideExisting(() => AbstractToolbar),
  OrigamiButtonOptions.provideFactory(() => ({disabled: computed(() => false), focusableWhenDisabled: signal(true)})),
  OrigamiButtonOptions.provideExisting(() => AbstractButton),
  OrigamiRadioGroupOptions.provideFactory(() => ({value: signal<string | null>('express'), disabled: computed(() => false)})),
  OrigamiRadioGroupOptions.provideExisting(() => AbstractRadioGroup),
  OrigamiRadioGroupItemOptions.provideFactory(() => ({value: signal('express'), disabled: computed(() => false), focusableWhenDisabled: signal(false)})),
  OrigamiRadioGroupItemOptions.provideExisting(() => AbstractRadioGroupItem),
  OrigamiTooltipOptions.provideFactory(() => ({open: signal(false), disabled: computed(() => false), openDelay: computed(() => 0)})),
  OrigamiTooltipOptions.provideExisting(() => AbstractTooltip),
  OrigamiTooltipContentOptions.provideFactory(() => ({id: signal('hint'), side: signal<OrigamiTooltipSide>('block-end'), align: signal<OrigamiTooltipAlign>('end'), gap: signal(6)})),
  OrigamiTooltipContentOptions.provideExisting(() => AbstractTooltipContent),
  OrigamiFieldLabelOptions.provideFactory(() => ({id: computed(() => 'email-label')})),
  OrigamiFieldLabelOptions.provideExisting(() => AbstractIdentity),
  OrigamiFieldControlOptions.provideFactory(() => ({id: signal('email')})),
  OrigamiFieldControlOptions.provideExisting(() => AbstractIdentity),
  OrigamiFieldDescriptionOptions.provideFactory(() => ({id: signal('email-hint')})),
  OrigamiFieldDescriptionOptions.provideExisting(() => AbstractIdentity),
  OrigamiFieldErrorOptions.provideFactory(() => ({id: signal('email-error')})),
  OrigamiFieldErrorOptions.provideExisting(() => AbstractIdentity),
  OrigamiCheckboxOptions.provideFactory(() => ({checked: signal(true), mixed: signal(false), disabled: computed(() => false), focusableWhenDisabled: signal(false), id: signal('terms')})),
  OrigamiCheckboxOptions.provideExisting(() => AbstractCheckboxControl),
  OrigamiSwitchOptions.provideFactory(() => ({checked: signal(false), disabled: signal(false), focusableWhenDisabled: signal(true), id: computed(() => 'notify')})),
  OrigamiSwitchOptions.provideExisting(() => AbstractBooleanControl),
  OrigamiSelectOptions.provideFactory(() => ({value: signal<number | null>(null), open: signal(false), disabled: computed(() => false)})),
  OrigamiSelectOptions.provideFactory(() => ({value: signal<string | null>('s'), open: signal(false), disabled: signal(false)})),
  OrigamiSelectOptions.provideExisting(() => AbstractSelect),
  OrigamiSelectMultipleOptions.provideFactory(() => ({value: signal<readonly number[]>([1, 2]), open: signal(false), disabled: computed(() => false)})),
  OrigamiSelectMultipleOptions.provideExisting(() => AbstractSelectMultiple),
  OrigamiSelectTriggerOptions.provideFactory(() => ({id: signal('country'), disabled: computed(() => false), focusableWhenDisabled: signal(false)})),
  OrigamiSelectTriggerOptions.provideExisting(() => AbstractPopoverTrigger),
  OrigamiSelectContentOptions.provideFactory(() => ({id: signal('countries'), side: signal<OrigamiPopoverSide>('block-end'), align: signal<OrigamiPopoverAlign>('start'), gap: signal(4)})),
  OrigamiSelectOptionOptions.provideFactory(() => ({value: signal(1), disabled: signal(false), label: signal<string | null>('One'), id: signal('one')})),
  OrigamiSelectOptionOptions.provideExisting(() => AbstractSelectOption),
  OrigamiComboboxOptions.provideFactory(() => ({value: signal<number | null>(null), query: signal(''), open: signal(false), disabled: computed(() => false)})),
  OrigamiComboboxOptions.provideExisting(() => AbstractCombobox),
  OrigamiComboboxMultipleOptions.provideFactory(() => ({value: signal<readonly number[]>([1, 2]), query: signal(''), open: signal(false), disabled: computed(() => false)})),
  OrigamiComboboxMultipleOptions.provideExisting(() => AbstractComboboxMultiple),
  OrigamiComboboxChipOptions.provideFactory(() => ({value: computed(() => 1)})),
  OrigamiComboboxChipOptions.provideExisting(() => AbstractComboboxChip),
  OrigamiComboboxInputOptions.provideFactory(() => ({id: computed(() => 'country')})),
  OrigamiComboboxInputOptions.provideExisting(() => AbstractIdentity),
  OrigamiComboboxTriggerOptions.provideFactory(() => ({id: signal('countries-button')})),
  OrigamiComboboxTriggerOptions.provideExisting(() => AbstractIdentity),
  OrigamiComboboxContentOptions.provideFactory(() => ({id: signal('countries'), side: signal<OrigamiPopoverSide>('block-end'), align: signal<OrigamiPopoverAlign>('start'), gap: signal(4)})),
  OrigamiComboboxOptionOptions.provideFactory(() => ({value: signal(1), label: signal<string | null>('One'), disabled: signal(false), id: signal('one')})),
  OrigamiComboboxOptionOptions.provideExisting(() => AbstractSelectOption),
  OrigamiDialogOptions.provideFactory(() => ({open: signal(false), dismissible: computed(() => true)})),
  OrigamiAlertDialogOptions.provideFactory(() => ({open: signal(false), dismissible: computed(() => false)})),
  OrigamiDialogTriggerOptions.provideFactory(() => ({id: signal('filters-trigger'), disabled: computed(() => false), focusableWhenDisabled: signal(false)})),
  OrigamiDialogContentOptions.provideFactory(() => ({id: signal('filters'), returnFocus: signal<HTMLElement | null>(null)})),
  OrigamiDialogTitleOptions.provideFactory(() => ({id: signal('filters-title')})),
  OrigamiDialogTitleOptions.provideExisting(() => AbstractIdentity),
  OrigamiDialogDescriptionOptions.provideFactory(() => ({id: computed(() => 'filters-description')})),
  OrigamiDialogDescriptionOptions.provideExisting(() => AbstractIdentity),
  OrigamiDialogCloseOptions.provideFactory(() => ({disabled: signal(false), focusableWhenDisabled: signal(true)})),
  OrigamiDialogCloseOptions.provideExisting(() => AbstractButton),
  OrigamiDialogSwipeHandleOptions.provideFactory(() => ({direction: signal<OrigamiDialogSwipeDirection>('inline-end')})),
  OrigamiToastRegionOptions.provideFactory(() => ({toaster: signal(typedToasts), duration: computed(() => 8000), limit: signal(Infinity)})),
  OrigamiToastRegionOptions.provideExisting(() => AbstractToastRegion),
  OrigamiToastOptions.provideFactory(() => ({toast: signal<OrigamiToastRecord<TypedToast>>({id: 'og-toast-1', data: {title: 'Saved', kind: 'success'}})})),
  OrigamiToastOptions.provideExisting(() => AbstractToast),
  OrigamiToastCloseOptions.provideFactory(() => ({disabled: signal(false), focusableWhenDisabled: signal(true)})),
  OrigamiToastCloseOptions.provideExisting(() => AbstractButton),
  OrigamiSliderOptions.provideFactory(() => ({value: signal(40), min: computed<number | undefined>(() => 20), max: signal<number | undefined>(undefined), step: computed(() => 10), disabled: signal(false), orientation: computed<OrigamiSliderOrientation>(() => 'vertical')})),
  OrigamiSliderOptions.provideExisting(() => AbstractSlider),
  OrigamiSliderMultipleOptions.provideFactory(() => ({value: signal<number[]>([20, 80]), minValue: computed(() => 0), maxValue: signal(500), step: computed(() => 5), minStepsBetweenThumbs: signal(2), disabled: signal(false), orientation: computed<OrigamiSliderOrientation>(() => 'horizontal')})),
  OrigamiSliderMultipleOptions.provideExisting(() => AbstractSliderMultiple),
  OrigamiNumberFieldOptions.provideFactory(() => ({value: signal<number | null>(12.5), locale: signal('el-GR'), min: signal<number | undefined>(0), max: signal<number | undefined>(1000), step: signal(1), minimumFractionDigits: signal<number | null>(2), maximumFractionDigits: signal<number | null>(2), useGrouping: signal(true), disabled: signal(false), readonly: signal(false)})),
  OrigamiNumberFieldOptions.provideExisting(() => AbstractNumberField),
  OrigamiOtpFieldOptions.provideFactory(() => ({value: signal('123'), length: signal(6), mask: signal(true), disabled: signal(false), readonly: signal(false)})),
  OrigamiOtpFieldOptions.provideExisting(() => AbstractOtpField),
  OrigamiFileFieldOptions.provideFactory(() => ({value: signal<File | null>(null), disabled: signal(false)})),
  OrigamiFileFieldOptions.provideExisting(() => AbstractFileField),
  OrigamiProgressOptions.provideFactory(() => ({value: signal<number | null>(30), max: signal(60), valueText: signal<string | null>(null)})),
  OrigamiProgressOptions.provideExisting(() => AbstractProgress),
  OrigamiMeterOptions.provideFactory(() => ({value: signal(40), min: signal(10), max: signal(70), valueText: signal<string | null>(null)})),
  OrigamiMeterOptions.provideExisting(() => AbstractMeter),
  OrigamiPaginationOptions.provideFactory(() => ({page: signal(1), total: signal(95), pageSize: signal(10), siblings: signal(1), boundaries: signal(1)})),
  OrigamiPaginationOptions.provideExisting(() => AbstractPagination),
  OrigamiPaginationItemOptions.provideFactory(() => ({page: signal(3)})),
  OrigamiPaginationItemOptions.provideExisting(() => AbstractPaginationItem),
  OrigamiStepperOptions.provideExisting(() => AbstractStepper),
  OrigamiStepperStepOptions.provideExisting(() => AbstractStepperStep),
  OrigamiStepperTriggerOptions.provideExisting(() => AbstractStepperTrigger),
  OrigamiTocLinkOptions.provideFactory(() => ({heading: signal('install')})),
  OrigamiTocLinkOptions.provideExisting(() => AbstractTocLink),
  OrigamiSortOptions.provideFactory(() => ({sort: signal<OrigamiSortDescriptor | null>(null), start: signal<OrigamiSortDirection>('descending'), clearable: signal(true), disabled: signal(false)})),
  OrigamiSortOptions.provideExisting(() => AbstractSort),
  OrigamiSortHeaderOptions.provideFactory(() => ({column: signal('name')})),
  OrigamiSortHeaderOptions.provideExisting(() => AbstractSortHeader),
  OrigamiFieldsetOptions.provideExisting(() => AbstractFieldset),
  OrigamiFieldsetLegendOptions.provideExisting(() => AbstractIdentity),
  OrigamiFieldsetDescriptionOptions.provideExisting(() => AbstractIdentity),
  OrigamiFieldsetErrorOptions.provideExisting(() => AbstractIdentity),
  OrigamiCheckboxGroupOptions.provideExisting(() => AbstractCheckboxGroup),
  OrigamiCheckboxGroupItemOptions.provideExisting(() => AbstractCheckboxGroupItem),
  OrigamiCheckboxGroupParentOptions.provideExisting(() => AbstractCheckboxGroupParent),
  OrigamiPasswordFieldOptions.provideFactory(() => ({visible: signal(false), disabled: signal(false)})),
  OrigamiPasswordFieldOptions.provideExisting(() => AbstractPasswordField),
  OrigamiRatingOptions.provideExisting(() => AbstractRating),
  OrigamiRatingItemOptions.provideExisting(() => AbstractRatingItem),
  OrigamiSplitterOptions.provideExisting(() => AbstractSplitter),
  OrigamiSplitterPanelOptions.provideExisting(() => AbstractSplitterPanel),
  OrigamiSplitterHandleOptions.provideExisting(() => AbstractSplitterHandle),
  OrigamiReorderListOptions.provideExisting(() => AbstractReorderList),
  OrigamiReorderItemOptions.provideExisting(() => AbstractReorderItem),
  OrigamiReorderMoveOptions.provideExisting(() => AbstractReorderMove),
  OrigamiHoverCardOptions.provideExisting(() => AbstractHoverCard),
  OrigamiTreeSingleOptions.provideExisting(() => AbstractTreeSingle),
  OrigamiTreeMultipleOptions.provideExisting(() => AbstractTreeMultiple),
  OrigamiTreeItemOptions.provideExisting(() => AbstractTreeItem),
  OrigamiAutocompleteOptions.provideExisting(() => AbstractAutocomplete),
  OrigamiAutocompleteItemOptions.provideExisting(() => AbstractAutocompleteItem),
  OrigamiNavigationMenuOptions.provideExisting(() => AbstractNavigationMenu),
  OrigamiNavigationMenuItemOptions.provideExisting(() => AbstractNavigationMenuItem),
  OrigamiNavigationMenuTriggerOptions.provideExisting(() => AbstractNavigationMenuTrigger),
  OrigamiNavigationMenuPanelOptions.provideExisting(() => AbstractNavigationMenuPanel),
  OrigamiColorPickerOptions.provideExisting(() => AbstractColorPicker),
  OrigamiColorSliderOptions.provideExisting(() => AbstractColorSlider),
  OrigamiCarouselOptions.provideExisting(() => AbstractCarousel),
  OrigamiCarouselSlideOptions.provideExisting(() => AbstractCarouselSlide),
  OrigamiCarouselPickerItemOptions.provideExisting(() => AbstractCarouselSlide),
  OrigamiQueryFieldOptions.provideExisting(() => AbstractQueryField),
  OrigamiAvatarImageOptions.provideFactory(() => ({src: signal<string | null>('/avatar.png')})),
  OrigamiAvatarImageOptions.provideExisting(() => AbstractAvatarImage),
  OrigamiScrollAreaOptions.provideFactory(() => ({hideDelay: signal(600)})),
  OrigamiScrollAreaOptions.provideExisting(() => AbstractScrollArea),
  OrigamiScrollAreaScrollbarOptions.provideFactory(() => ({orientation: signal<OrigamiScrollAreaOrientation>('vertical')})),
  OrigamiScrollAreaScrollbarOptions.provideExisting(() => AbstractScrollAreaScrollbar),
];
export function deferredCollapsible(): () => OrigamiCollapsibleOptions { return injectDeferred(OrigamiCollapsibleOptions); }
`;

await writeFile(providerFile, providerSource);
negativeEvidence.push(...(await verifyExpectedErrors(providerFile, providerSource)));

// MB1: the Menu Trigger factory without `focusableWhenDisabled` fails for that member alone.
const triggerFactoryCase = negativeEvidence.find((entry) =>
  entry.assertion.includes("a Menu Trigger factory, also ogMenubarTrigger's"),
);

assert.ok(triggerFactoryCase, "MB1's Menu Trigger factory case is missing");
assert.deepEqual(
  triggerFactoryCase.diagnostics.map((diagnostic) => diagnostic.code),
  [2741],
  "MB1's Menu Trigger factory case must fail with TS2741 (missing focusableWhenDisabled)",
);

// SH1: each Sort declaration negative fails with its intended diagnostic alone, so an unrelated
// error on the same statement can't stand in for the rejection.
const sortNegatives = [
  ["a Sort factory must supply disabled", [2741]],
  ["Sort sort is writable: Sort Buttons write it", [2739]],
  ["a Sort direction is ascending or descending, never asc", [2322]],
  ["a Sort Header column is a string", [2322]],
  ["a descriptor's direction is ascending or descending, never asc", [2322]],
  ["Sort State sort is readonly", [2339]],
  ["Sort State disabled is readonly", [2339]],
  ["Sort Header State next is readonly", [2339]],
  ["Sort Header State direction is readonly", [2339]],
  ["an inactive header's direction is null", [2322]],
  ["a descriptor's column is readonly", [2540]],
];

for (const [assertion, codes] of /** @type {[string, number[]][]} */ (sortNegatives)) {
  const found = negativeEvidence.filter((entry) => entry.assertion.includes(assertion));

  assert.equal(found.length, 1, `SH1's case "${assertion}" is missing or repeated`);
  assert.deepEqual(
    found[0].diagnostics.map((diagnostic) => diagnostic.code),
    codes,
    `SH1's case "${assertion}" must fail with TS${codes.join(", TS")} alone: ${JSON.stringify(found[0].diagnostics)}`,
  );
}

// CG: each Checkbox group declaration negative fails with its intended diagnostic alone.
const checkboxGroupNegatives = [
  ["a Checkbox group factory must supply disabled", [2741]],
  ["a Checkbox group value is writable: members write it", [2739]],
  ["a Checkbox group value holds strings", [2322]],
  ["a Checkbox group Item factory must supply value", [2741]],
  ["a Checkbox group Item value is a string", [2322]],
  ["a Checkbox group Parent factory must supply id", [2741]],
  ["Checkbox group State value is readonly", [2339]],
  ["Checkbox group State value is a readonly array", [2339]],
  ["Checkbox group State disabled is readonly", [2339]],
];

for (const [assertion, codes] of /** @type {[string, number[]][]} */ (checkboxGroupNegatives)) {
  const found = negativeEvidence.filter((entry) => entry.assertion.includes(assertion));

  assert.equal(found.length, 1, `CG's case "${assertion}" is missing or repeated`);
  assert.deepEqual(
    found[0].diagnostics.map((diagnostic) => diagnostic.code),
    codes,
    `CG's case "${assertion}" must fail with TS${codes.join(", TS")} alone: ${JSON.stringify(found[0].diagnostics)}`,
  );
}

// PW1: each password field declaration negative fails with its intended diagnostic alone.
const passwordFieldNegatives = [
  ["a password field factory must supply disabled", [2741]],
  ["password field visible is writable: Toggles and the remask write it", [2739]],
  ["password field visible is a boolean", [2322]],
  ["password field State visible is readonly", [2339]],
  ["password field State disabled is readonly", [2339]],
];

for (const [assertion, codes] of /** @type {[string, number[]][]} */ (passwordFieldNegatives)) {
  const found = negativeEvidence.filter((entry) => entry.assertion.includes(assertion));

  assert.equal(found.length, 1, `PW1's case "${assertion}" is missing or repeated`);
  assert.deepEqual(
    found[0].diagnostics.map((diagnostic) => diagnostic.code),
    codes,
    `PW1's case "${assertion}" must fail with TS${codes.join(", TS")} alone: ${JSON.stringify(found[0].diagnostics)}`,
  );
}

// HC1: each Hover card declaration negative fails with its intended diagnostic alone.
const hoverCardNegatives = [
  ["a Hover card factory must supply closeDelay", [2741]],
  ["Hover card open is writable: intent and dismissal write it", [2739]],
  ["a Hover card delay is a number", [2322]],
  ["a Hover card Content side is a logical side", [2322]],
  ["Hover card State open is readonly", [2339]],
  ["Hover card Content State open is readonly", [2339]],
];

for (const [assertion, codes] of /** @type {[string, number[]][]} */ (hoverCardNegatives)) {
  const found = negativeEvidence.filter((entry) => entry.assertion.includes(assertion));

  assert.equal(found.length, 1, `HC1's case "${assertion}" is missing or repeated`);
  assert.deepEqual(
    found[0].diagnostics.map((diagnostic) => diagnostic.code),
    codes,
    `HC1's case "${assertion}" must fail with TS${codes.join(", TS")} alone: ${JSON.stringify(found[0].diagnostics)}`,
  );
}

// AC1: each Autocomplete declaration negative fails with its intended diagnostic alone.
const autocompleteNegatives = [
  ["an Autocomplete factory must supply autoHighlight", [2741]],
  ["Autocomplete value is writable: typing and choosing write it", [2739]],
  ["an Autocomplete Item value is text or null", [2322]],
  ["an Autocomplete Content side is a logical side", [2322]],
  ["Autocomplete State open is a read-only request", [2339]],
  ["Autocomplete State value is readonly", [2339]],
];

for (const [assertion, codes] of /** @type {[string, number[]][]} */ (autocompleteNegatives)) {
  const found = negativeEvidence.filter((entry) => entry.assertion.includes(assertion));

  assert.equal(found.length, 1, `AC1's case "${assertion}" is missing or repeated`);
  assert.deepEqual(
    found[0].diagnostics.map((diagnostic) => diagnostic.code),
    codes,
    `AC1's case "${assertion}" must fail with TS${codes.join(", TS")} alone: ${JSON.stringify(found[0].diagnostics)}`,
  );
}

// NV1: each Navigation menu declaration negative fails with its intended diagnostic alone.
const navigationMenuNegatives = [
  ["a Navigation menu factory must supply closeDelay", [2741]],
  ["Navigation menu value is writable: activation, intent and dismissal write it", [2739]],
  ["a Navigation menu delay is a number", [2322]],
  ["a Navigation menu Item value is a string", [2322]],
  ["a Navigation menu Trigger factory must supply focusableWhenDisabled", [2741]],
  ["Navigation menu State value is readonly", [2339]],
];

for (const [assertion, codes] of /** @type {[string, number[]][]} */ (navigationMenuNegatives)) {
  const found = negativeEvidence.filter((entry) => entry.assertion.includes(assertion));

  assert.equal(found.length, 1, `NV1's case "${assertion}" is missing or repeated`);
  assert.deepEqual(
    found[0].diagnostics.map((diagnostic) => diagnostic.code),
    codes,
    `NV1's case "${assertion}" must fail with TS${codes.join(", TS")} alone: ${JSON.stringify(found[0].diagnostics)}`,
  );
}

// CR1: each Carousel declaration negative fails with its intended diagnostic alone.
const carouselNegatives = [
  ["a Carousel factory must supply slideRoleDescription", [2741]],
  ["Carousel value is writable: the controls and a swipe write it", [2739]],
  ["a Carousel rotationInterval is a number or null", [2322]],
  ["a Carousel Slide value is a string", [2322]],
  ["a Carousel picker item value is a string", [2322]],
  ["Carousel State value is readonly", [2339]],
  ["Carousel State rotating is readonly", [2339]],
];

for (const [assertion, codes] of /** @type {[string, number[]][]} */ (carouselNegatives)) {
  const found = negativeEvidence.filter((entry) => entry.assertion.includes(assertion));

  assert.equal(found.length, 1, `CR1's case "${assertion}" is missing or repeated`);
  assert.deepEqual(
    found[0].diagnostics.map((diagnostic) => diagnostic.code),
    codes,
    `CR1's case "${assertion}" must fail with TS${codes.join(", TS")} alone: ${JSON.stringify(found[0].diagnostics)}`,
  );
}

// Each negative template holds exactly one intended mismatch; a valid control per family
// proves the same imports/members compile, so a missing package cannot pass as a negative.
const families = {
  accordion: {
    imports: `import { OrigamiAccordionSingle, OrigamiAccordionMultiple } from "@loozo/origami-ui/accordion";`,
    directives: "OrigamiAccordionSingle, OrigamiAccordionMultiple",
    members: `
  readonly single = signal<string | null>(null);
  readonly multiple = signal<readonly string[]>([]);
  singleOutput(value: string | null): void { this.single.set(value); }
  multipleOutput(value: readonly string[]): void { this.multiple.set(value); }`,
  },
  foundation: {
    imports: `import { OrigamiPresence } from "@loozo/origami-ui/presence";
import { OrigamiCollapsible, OrigamiCollapsibleTrigger } from "@loozo/origami-ui/collapsible";`,
    directives: "OrigamiPresence, OrigamiCollapsible, OrigamiCollapsibleTrigger",
    members: `
  readonly present = signal(true);
  readonly wrongPresent = signal("wrong");
  expandedOutput(value: boolean): void { void value; }
  wrongOutput(value: string): void { void value; }`,
  },
  toggle: {
    imports: `import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiToggle, OrigamiToggleState } from "@loozo/origami-ui/toggle";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives: "FormField, OrigamiToggle, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly checked = signal(false);
  readonly wrongChecked = signal("pressed");
  readonly model = signal({ bold: false });
  readonly form = form(this.model, (path) => { required(path.bold); });
  checkedOutput(value: boolean): void { void value; }
  touched(): void {}
  wrongOutput(value: string): void { void value; }
  observeToggle(state: OrigamiToggleState): void { void state; }`,
  },
  tabs: {
    imports: `import { OrigamiTabs, OrigamiTabsList, OrigamiTabsTrigger, OrigamiTabsPanel, OrigamiTabsIndicator } from "@loozo/origami-ui/tabs";`,
    directives:
      "OrigamiTabs, OrigamiTabsList, OrigamiTabsTrigger, OrigamiTabsPanel, OrigamiTabsIndicator",
    members: `
  readonly selected = signal<string | null>(null);
  readonly wrongSelected = signal(1);
  valueOutput(value: string | null): void { void value; }
  wrongOutput(value: number): void { void value; }`,
  },
  "toggle-group": {
    imports: `import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiToggleGroupSingle, OrigamiToggleGroupMultiple, OrigamiToggleGroupItem, OrigamiToggleGroupIndicator } from "@loozo/origami-ui/toggle-group";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiToggleGroupSingle, OrigamiToggleGroupMultiple, OrigamiToggleGroupItem, OrigamiToggleGroupIndicator, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly alignment = signal<string | null>(null);
  readonly marks = signal<readonly string[]>([]);
  readonly model = signal<{ alignment: string | null; marks: string[]; frozen: readonly string[] }>({ alignment: null, marks: [], frozen: [] });
  readonly form = form(this.model, (path) => { required(path.alignment); });
  touched(): void {}
  alignmentOutput(value: string | null): void { void value; }
  marksOutput(value: readonly string[]): void { void value; }
  wrongOutput(value: number): void { void value; }`,
  },
  toolbar: {
    imports: `import { OrigamiToolbar, OrigamiToolbarItem, OrigamiToolbarToggle, OrigamiToolbarPopoverTrigger, OrigamiToolbarMenuTrigger } from "@loozo/origami-ui/toolbar";
import { OrigamiPopover } from "@loozo/origami-ui/popover";
import { OrigamiMenu, OrigamiMenuState } from "@loozo/origami-ui/menu";
import { OrigamiToggleState } from "@loozo/origami-ui/toggle";
import { OrigamiToggleGroupMultiple, OrigamiToggleGroupItem } from "@loozo/origami-ui/toggle-group";`,
    directives:
      "OrigamiToolbar, OrigamiToolbarItem, OrigamiToolbarToggle, OrigamiToolbarPopoverTrigger, OrigamiToolbarMenuTrigger, OrigamiPopover, OrigamiMenu, OrigamiToggleGroupMultiple, OrigamiToggleGroupItem",
    members: `
  readonly checked = signal(false);
  readonly wrongChecked = signal("pressed");
  readonly marks = signal<readonly string[]>([]);
  observeToggle(state: OrigamiToggleState): void { void state; }
  observeMenu(state: OrigamiMenuState): void { void state; }
  observeString(value: string): void { void value; }`,
  },
  menubar: {
    imports: `import { OrigamiMenubar, OrigamiMenubarTrigger } from "@loozo/origami-ui/menubar";
import { OrigamiMenu, OrigamiMenuContent, OrigamiMenuItem, OrigamiMenuState } from "@loozo/origami-ui/menu";`,
    directives:
      "OrigamiMenubar, OrigamiMenubarTrigger, OrigamiMenu, OrigamiMenuContent, OrigamiMenuItem",
    members: `
  readonly locked = signal(false);
  observeMenu(state: OrigamiMenuState): void { void state; }
  observeString(value: string): void { void value; }`,
  },
  "context-menu": {
    imports: `import { OrigamiContextMenuTrigger, OrigamiMenu, OrigamiMenuContent, OrigamiMenuItem, OrigamiMenuState } from "@loozo/origami-ui/menu";`,
    directives: "OrigamiContextMenuTrigger, OrigamiMenu, OrigamiMenuContent, OrigamiMenuItem",
    members: `
  observeMenu(state: OrigamiMenuState): void { void state; }
  observeString(value: string): void { void value; }`,
  },
  button: {
    imports: `import { OrigamiButton } from "@loozo/origami-ui/button";`,
    directives: "OrigamiButton",
    members: `
  readonly saving = signal(false);`,
  },
  tooltip: {
    imports: `import { OrigamiTooltip, OrigamiTooltipTrigger, OrigamiTooltipContent, OrigamiTooltipState, OrigamiTooltipContentState } from "@loozo/origami-ui/tooltip";
import { OrigamiButton } from "@loozo/origami-ui/button";
import { OrigamiToggle } from "@loozo/origami-ui/toggle";`,
    directives:
      "OrigamiTooltip, OrigamiTooltipTrigger, OrigamiTooltipContent, OrigamiButton, OrigamiToggle",
    members: `
  readonly open = signal(false);
  readonly wrongOpen = signal("open");
  readonly checked = signal(false);
  openOutput(value: boolean): void { void value; }
  observeTooltip(state: OrigamiTooltipState): void { void state; }
  observeContent(state: OrigamiTooltipContentState): void { void state; }
  observeString(value: string): void { void value; }`,
  },
  state: {
    imports: `import { OrigamiPresenceState } from "@loozo/origami-ui/presence";
import { OrigamiCollapsible, OrigamiCollapsiblePanel, OrigamiCollapsibleState } from "@loozo/origami-ui/collapsible";
import { OrigamiAccordionSingle, OrigamiAccordionItem, OrigamiAccordionPanel } from "@loozo/origami-ui/accordion";
import { OrigamiToggleState } from "@loozo/origami-ui/toggle";
import { OrigamiToggleGroupSingle, OrigamiToggleGroupItem } from "@loozo/origami-ui/toggle-group";`,
    directives:
      "OrigamiCollapsible, OrigamiCollapsiblePanel, OrigamiAccordionSingle, OrigamiAccordionItem, OrigamiAccordionPanel, OrigamiToggleGroupSingle, OrigamiToggleGroupItem",
    members: `
  observeCollapsible(state: OrigamiCollapsibleState): void { void state; }
  observePresence(state: OrigamiPresenceState): void { void state; }
  observeToggle(state: OrigamiToggleState): void { void state; }
  observeBoolean(value: boolean): void { void value; }`,
  },
  field: {
    imports: `import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiField, OrigamiFieldLabel, OrigamiFieldControl, OrigamiFieldDescription, OrigamiFieldError, OrigamiFieldState } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiField, OrigamiFieldLabel, OrigamiFieldControl, OrigamiFieldDescription, OrigamiFieldError",
    members: `
  readonly model = signal({ email: "" });
  readonly form = form(this.model, (path) => { required(path.email); });
  observeField(state: OrigamiFieldState): void { void state; }
  observeString(value: string): void { void value; }`,
  },
  "boolean-controls": {
    imports: `import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiCheckbox, OrigamiCheckboxState } from "@loozo/origami-ui/checkbox";
import { OrigamiSwitch, OrigamiSwitchState } from "@loozo/origami-ui/switch";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives: "FormField, OrigamiCheckbox, OrigamiSwitch, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly checked = signal(false);
  readonly mixed = signal(true);
  readonly wrongChecked = signal("yes");
  readonly wrongMixed = signal("yes");
  readonly model = signal({ terms: false, notify: true });
  readonly form = form(this.model, (path) => { required(path.terms); });
  checkedOutput(value: boolean): void { void value; }
  touched(): void {}
  wrongOutput(value: string): void { void value; }
  observeCheckbox(state: OrigamiCheckboxState): void { void state; }
  observeSwitch(state: OrigamiSwitchState): void { void state; }
  observeString(value: string): void { void value; }`,
  },
  dialog: {
    imports: `import { OrigamiDialog, OrigamiAlertDialog, OrigamiDialogTrigger, OrigamiDialogContent, OrigamiDialogTitle, OrigamiDialogDescription, OrigamiDialogClose, OrigamiDialogSwipeHandle, OrigamiDialogState, OrigamiDialogContentState, type OrigamiDialogSwipeDirection } from "@loozo/origami-ui/dialog";`,
    directives:
      "OrigamiDialog, OrigamiAlertDialog, OrigamiDialogTrigger, OrigamiDialogContent, OrigamiDialogTitle, OrigamiDialogDescription, OrigamiDialogClose, OrigamiDialogSwipeHandle",
    members: `
  readonly open = signal(false);
  readonly edge = signal<OrigamiDialogSwipeDirection>("down");
  observeHandle(handle: OrigamiDialogSwipeHandle): void { void handle; }
  readonly wrongOpen = signal("yes");
  openOutput(value: boolean): void { void value; }
  observeDialog(state: OrigamiDialogState): void { void state; }
  observeContent(state: OrigamiDialogContentState): void { void state; }
  observeString(value: string): void { void value; }`,
  },
  "dialog-swipe-composer": {
    imports: `import { Directive } from "@angular/core";
import { OrigamiDialog, OrigamiDialogContent, OrigamiDialogSwipeHandle } from "@loozo/origami-ui/dialog";
@Directive({ selector: "[appSheetHandle]", hostDirectives: [OrigamiDialogSwipeHandle] })
export class AppSheetHandle {}`,
    directives: "OrigamiDialog, OrigamiDialogContent, AppSheetHandle",
    members: "",
  },
  "dialog-swipe-exposed": {
    imports: `import { Directive } from "@angular/core";
import { OrigamiDialog, OrigamiDialogContent, OrigamiDialogSwipeHandle } from "@loozo/origami-ui/dialog";
@Directive({ selector: "[appSheetHandle]", hostDirectives: [{ directive: OrigamiDialogSwipeHandle, inputs: ["direction"] }] })
export class AppSheetHandle {}`,
    directives: "OrigamiDialog, OrigamiDialogContent, AppSheetHandle",
    members: "",
  },
  toast: {
    imports: `import { Service, inject } from "@angular/core";
import { OrigamiToaster, OrigamiToastRegion, OrigamiToast, OrigamiToastClose, OrigamiToastState, type OrigamiToastRecord } from "@loozo/origami-ui/toast";
interface TypedToast { title: string; kind: "success" | "error" }
interface OtherToast { message: string }
@Service()
class TypedToasts extends OrigamiToaster<TypedToast> {}`,
    directives: "OrigamiToastRegion, OrigamiToast, OrigamiToastClose",
    members: `
  readonly toasts = inject(TypedToasts);
  observeRecords(records: readonly OrigamiToastRecord<TypedToast>[]): void { void records; }
  observeOther(records: readonly OrigamiToastRecord<OtherToast>[]): void { void records; }
  observeToast(state: OrigamiToastState): void { void state; }
  observeKind(kind: "success" | "error"): void { void kind; }
  observeString(value: string): void { void value; }`,
  },
  slider: {
    imports: `import { FormField, form, max, maxLength, min, minLength } from "@angular/forms/signals";
import { OrigamiSlider, OrigamiSliderMultiple, OrigamiSliderTrack, OrigamiSliderThumb, OrigamiSliderState, OrigamiSliderMultipleState, type OrigamiSliderOrientation } from "@loozo/origami-ui/slider";
import type { Observable } from "rxjs";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiSlider, OrigamiSliderMultiple, OrigamiSliderTrack, OrigamiSliderThumb, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly volume = signal(40);
  readonly label = signal("40");
  readonly model = signal<{ zoom: number }>({ zoom: 100 });
  readonly form = form(this.model, (path) => { min(path.zoom, 20); max(path.zoom, 180); });
  touched(): void {}
  numberOutput(value: number): void { void value; }
  stringOutput(value: string): void { void value; }
  observeState(state: OrigamiSliderState): void { void state; }
  observeCommits(commits: Observable<number>): void { void commits; }
  observeOrientation(orientation: OrigamiSliderOrientation): void { void orientation; }
  observeBoolean(value: boolean): void { void value; }
  readonly prices = signal<readonly number[]>([20, 80]);
  readonly ranges = signal<{ mutable: number[]; frozen: readonly number[]; scalar: number; labels: string[] }>({ mutable: [20, 80], frozen: [1, 2], scalar: 3, labels: [] });
  readonly rangeForm = form(this.ranges, (path) => { minLength(path.mutable, 2); maxLength(path.mutable, 2); minLength(path.frozen, 2); });
  numbersOutput(value: readonly number[]): void { void value; }
  mutableOutput(value: number[]): void { void value; }
  observeMultipleState(state: OrigamiSliderMultipleState): void { void state; }
  observeMultipleCommits(commits: Observable<readonly number[]>): void { void commits; }`,
  },
  select: {
    imports: `import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiSelect, OrigamiSelectMultiple, OrigamiSelectTrigger, OrigamiSelectContent, OrigamiSelectOption, OrigamiSelectOptionState, type OrigamiSelectOptionRecord } from "@loozo/origami-ui/select";
import { OrigamiField, OrigamiFieldLabel, OrigamiFieldDescription } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiSelect, OrigamiSelectMultiple, OrigamiSelectTrigger, OrigamiSelectContent, OrigamiSelectOption, OrigamiField, OrigamiFieldLabel, OrigamiFieldDescription",
    members: `
  readonly model = signal<{ priority: number | null; agree: boolean | null; size: string | null; shape: { id: number } | null; tags: string[]; ids: number[]; flags: boolean[] }>({ priority: null, agree: null, size: null, shape: null, tags: [], ids: [], flags: [] });
  readonly counts = signal<readonly number[]>([]);
  countsOutput(value: readonly number[]): void { void value; }
  tagsOutput(value: readonly string[]): void { void value; }
  flagsOutput(value: readonly boolean[]): void { void value; }
  observeRecords(value: readonly OrigamiSelectOptionRecord<number>[]): void { void value; }
  readonly form = form(this.model, (path) => { required(path.priority); });
  touched(): void {}
  readonly count = signal<number | null>(null);
  readonly agree = signal<boolean | null>(null);
  readonly size = signal<string | null>("m");
  readonly shape = signal<{ id: number } | null>(null);
  readonly open = signal(false);
  countOutput(value: number | null): void { void value; }
  agreeOutput(value: boolean | null): void { void value; }
  stringOutput(value: string | null): void { void value; }
  observeRecord(value: OrigamiSelectOptionRecord<number> | null): void { void value; }
  observeOption(state: OrigamiSelectOptionState): void { void state; }
  observeBoolean(value: boolean): void { void value; }`,
  },
  combobox: {
    imports: `import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiCombobox, OrigamiComboboxMultiple, OrigamiComboboxChips, OrigamiComboboxChip, OrigamiComboboxChipRemove, OrigamiComboboxInput, OrigamiComboboxTrigger, OrigamiComboboxContent, OrigamiComboboxOption, OrigamiComboboxOptionState } from "@loozo/origami-ui/combobox";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiCombobox, OrigamiComboboxMultiple, OrigamiComboboxChips, OrigamiComboboxChip, OrigamiComboboxChipRemove, OrigamiComboboxInput, OrigamiComboboxTrigger, OrigamiComboboxContent, OrigamiComboboxOption, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly model = signal<{ planet: number | null; code: string | null; countries: string[]; ids: number[] }>({ planet: null, code: null, countries: [], ids: [] });
  readonly counts = signal<readonly number[]>([]);
  countsOutput(value: readonly number[]): void { void value; }
  stringsOutput(value: readonly string[]): void { void value; }
  readonly form = form(this.model, (path) => { required(path.planet); });
  readonly count = signal<number | null>(null);
  readonly shape = signal<{ id: number } | null>(null);
  readonly query = signal("");
  readonly open = signal(false);
  touched(): void {}
  countOutput(value: number | null): void { void value; }
  stringOutput(value: string | null): void { void value; }
  queryOutput(value: string): void { void value; }
  observeOption(state: OrigamiComboboxOptionState): void { void state; }
  observeBoolean(value: boolean): void { void value; }`,
  },
  calendar: {
    imports: `import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiCalendar, OrigamiCalendarMultiple, OrigamiCalendarRange, OrigamiMonthCalendar, OrigamiCalendarGrid, OrigamiCalendarCell, OrigamiCalendarHeading, OrigamiCalendarPrevious, OrigamiCalendarNext, type OrigamiCalendarDayRecord, type OrigamiCalendarPeriodRecord, type OrigamiDateRange } from "@loozo/origami-ui/calendar";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiCalendar, OrigamiCalendarMultiple, OrigamiCalendarRange, OrigamiMonthCalendar, OrigamiCalendarGrid, OrigamiCalendarCell, OrigamiCalendarHeading, OrigamiCalendarPrevious, OrigamiCalendarNext, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly day = signal<string | null>(null);
  readonly days = signal<readonly string[]>([]);
  readonly period = signal<OrigamiDateRange | null>(null);
  readonly month = signal<string | null>(null);
  readonly view = signal<"days" | "months" | "years">("days");
  readonly monthView = signal<"months" | "years">("months");
  readonly count = signal<number | null>(null);
  readonly model = signal<{ day: string | null; days: readonly string[]; period: OrigamiDateRange | null; count: number | null; start: string | null }>({ day: null, days: [], period: null, count: null, start: null });
  readonly form = form(this.model, (path) => { required(path.day); });
  weekend(date: string): boolean { return date.endsWith("-01"); }
  touched(): void {}
  dayOutput(value: string | null): void { void value; }
  monthOutput(value: string | null): void { void value; }
  countOutput(value: number | null): void { void value; }
  observeMonth(value: string): void { void value; }
  observeWeeks(value: readonly (readonly OrigamiCalendarDayRecord[])[]): void { void value; }
  daysOutput(value: readonly string[]): void { void value; }
  periodOutput(value: OrigamiDateRange | null): void { void value; }
  anchorOutput(value: string | null): void { void value; }
  viewOutput(value: "days" | "months" | "years"): void { void value; }
  monthViewOutput(value: "months" | "years"): void { void value; }
  observePeriods(value: readonly (readonly OrigamiCalendarPeriodRecord[])[]): void { void value; }`,
  },
  "number-field": {
    imports: `import { FormField, form, max, min, required } from "@angular/forms/signals";
import { OrigamiNumberField, OrigamiNumberFieldInput, OrigamiNumberFieldIncrement, OrigamiNumberFieldDecrement, OrigamiNumberFieldState } from "@loozo/origami-ui/number-field";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiNumberField, OrigamiNumberFieldInput, OrigamiNumberFieldIncrement, OrigamiNumberFieldDecrement, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly count = signal<number | null>(null);
  readonly label = signal<string | null>(null);
  readonly model = signal<{ amount: number | null; label: string | null }>({ amount: null, label: null });
  readonly form = form(this.model, (path) => { required(path.amount); min(path.amount, 0); max(path.amount, 1000); });
  touched(): void {}
  countOutput(value: number | null): void { void value; }
  labelOutput(value: string | null): void { void value; }
  observeState(state: OrigamiNumberFieldState): void { void state; }`,
  },
  "otp-field": {
    imports: `import { FormField, form, pattern, required } from "@angular/forms/signals";
import { OrigamiOtpField, OrigamiOtpFieldInput, OrigamiOtpFieldState, type OrigamiOtpFieldCell } from "@loozo/origami-ui/otp-field";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives: "FormField, OrigamiOtpField, OrigamiOtpFieldInput, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly code = signal("");
  readonly model = signal<{ code: string; amount: number | null }>({ code: "", amount: null });
  readonly form = form(this.model, (path) => { required(path.code); pattern(path.code, /^[0-9]{6}$/); });
  touched(): void {}
  codeOutput(value: string): void { void value; }
  countOutput(value: number): void { void value; }
  observeCell(cell: OrigamiOtpFieldCell): void { void cell; }
  observeState(state: OrigamiOtpFieldState): void { void state; }`,
  },
  "file-field": {
    imports: `import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiFileField, OrigamiFileFieldInput, OrigamiFileFieldDropZone, OrigamiFileFieldClear, OrigamiFileFieldState } from "@loozo/origami-ui/file-field";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiFileField, OrigamiFileFieldInput, OrigamiFileFieldDropZone, OrigamiFileFieldClear, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly attachment = signal<File | null>(null);
  readonly model = signal<{ file: File | null; label: string | null; files: File[] }>({ file: null, label: null, files: [] });
  readonly form = form(this.model, (path) => { required(path.file); });
  touched(): void {}
  fileOutput(value: File | null): void { void value; }
  labelOutput(value: string | null): void { void value; }
  observeState(state: OrigamiFileFieldState): void { void state; }`,
  },
  progress: {
    imports: `import { OrigamiProgress, OrigamiProgressState } from "@loozo/origami-ui/progress";`,
    directives: "OrigamiProgress",
    members: `
  readonly step = signal<number | null>(2);
  readonly steps = signal(4);
  readonly label = signal<string | null>(null);
  readonly count = signal(1);
  numberOutput(value: number | null): void { void value; }
  textOutput(value: string | null): void { void value; }
  booleanOutput(value: boolean): void { void value; }
  observeState(state: OrigamiProgressState): void { void state; }`,
  },
  meter: {
    imports: `import { OrigamiMeter, OrigamiMeterState } from "@loozo/origami-ui/meter";`,
    directives: "OrigamiMeter",
    members: `
  readonly percentage = signal(75);
  readonly maybe = signal<number | undefined>(75);
  readonly lower = signal(10);
  readonly upper = signal(20);
  readonly label = signal<string | null>(null);
  numberOutput(value: number): void { void value; }
  textOutput(value: string): void { void value; }
  observeState(state: OrigamiMeterState): void { void state; }`,
  },
  "meter-composer": {
    imports: `import { Directive } from "@angular/core";
import { OrigamiMeter } from "@loozo/origami-ui/meter";
@Directive({ selector: "[appGauge]", hostDirectives: [{ directive: OrigamiMeter, inputs: ["min", "max"] }] })
export class AppGauge {}`,
    directives: "AppGauge",
    members: "",
  },
  pagination: {
    imports: `import { OrigamiPagination, OrigamiPaginationItem, OrigamiPaginationLink, OrigamiPaginationFirst, OrigamiPaginationPrevious, OrigamiPaginationNext, OrigamiPaginationLast, OrigamiPaginationState } from "@loozo/origami-ui/pagination";`,
    directives:
      "OrigamiPagination, OrigamiPaginationItem, OrigamiPaginationLink, OrigamiPaginationFirst, OrigamiPaginationPrevious, OrigamiPaginationNext, OrigamiPaginationLast",
    members: `
  readonly page = signal(1);
  readonly text = signal("1");
  readonly total = signal(95);
  readonly maybe = signal<number | undefined>(95);
  numberOutput(value: number): void { void value; }
  observeState(state: OrigamiPaginationState): void { void state; }`,
  },
  "pagination-composer": {
    imports: `import { Directive } from "@angular/core";
import { OrigamiPagination } from "@loozo/origami-ui/pagination";
@Directive({ selector: "[appPager]", hostDirectives: [{ directive: OrigamiPagination, inputs: ["page", "pageSize"] }] })
export class AppPager {}`,
    directives: "AppPager",
    members: "",
  },
  "pagination-item-composer": {
    imports: `import { Directive } from "@angular/core";
import { OrigamiPagination, OrigamiPaginationItem } from "@loozo/origami-ui/pagination";
@Directive({ selector: "button[appPageButton]", hostDirectives: [OrigamiPaginationItem] })
export class AppPageButton {}`,
    directives: "OrigamiPagination, AppPageButton",
    members: "",
  },
  stepper: {
    imports: `import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiStepper, OrigamiStepperStep, OrigamiStepperTrigger, OrigamiStepperNext, OrigamiStepperPrevious, OrigamiStepperState } from "@loozo/origami-ui/stepper";`,
    directives:
      "FormField, OrigamiStepper, OrigamiStepperStep, OrigamiStepperTrigger, OrigamiStepperNext, OrigamiStepperPrevious",
    members: `
  readonly step = signal<string | null>(null);
  readonly model = signal({ shipping: { name: "" }, notes: "" });
  readonly checkout = form(this.model, (path) => { required(path.shipping.name); });
  readonly plain = signal({ name: "" });
  textOutput(value: string | null): void { void value; }
  numberOutput(value: number): void { void value; }
  observeState(state: OrigamiStepperState): void { void state; }`,
  },
  toc: {
    imports: `import { OrigamiToc, OrigamiTocLink, OrigamiTocState } from "@loozo/origami-ui/toc";`,
    directives: "OrigamiToc, OrigamiTocLink",
    members: `
  readonly heading = signal("install");
  readonly maybe = signal<string | undefined>("install");
  readonly count = signal(1);
  textOutput(value: string | null): void { void value; }
  observeState(state: OrigamiTocState): void { void state; }`,
  },
  "toc-link-exposed": {
    imports: `import { Directive } from "@angular/core";
import { OrigamiToc, OrigamiTocLink } from "@loozo/origami-ui/toc";
@Directive({ selector: "a[appTocEntry]", hostDirectives: [{ directive: OrigamiTocLink, inputs: ["ogTocLink"] }] })
export class AppTocEntry {}`,
    directives: "OrigamiToc, AppTocEntry",
    members: "",
  },
  "toc-link-composer": {
    imports: `import { Directive } from "@angular/core";
import { OrigamiToc, OrigamiTocLink } from "@loozo/origami-ui/toc";
@Directive({ selector: "a[appTocEntry]", hostDirectives: [OrigamiTocLink] })
export class AppTocEntry {}`,
    directives: "OrigamiToc, AppTocEntry",
    members: "",
  },
  sort: {
    imports: `import { OrigamiSort, OrigamiSortHeader, OrigamiSortButton, OrigamiSortState, OrigamiSortHeaderState, type OrigamiSortDescriptor } from "@loozo/origami-ui/sort";`,
    directives: "OrigamiSort, OrigamiSortHeader, OrigamiSortButton",
    members: `
  readonly sort = signal<OrigamiSortDescriptor | null>(null);
  readonly text = signal("name");
  readonly key = signal("submitted");
  readonly maybe = signal<string | undefined>("name");
  readonly busy = signal(false);
  sortOutput(value: OrigamiSortDescriptor | null): void { void value; }
  observeState(state: OrigamiSortState): void { void state; }
  observeHeader(state: OrigamiSortHeaderState): void { void state; }`,
  },
  "sort-header-composer": {
    imports: `import { Directive } from "@angular/core";
import { OrigamiSort, OrigamiSortHeader } from "@loozo/origami-ui/sort";
@Directive({ selector: "th[appColumn]", hostDirectives: [OrigamiSortHeader] })
export class AppColumn {}`,
    directives: "OrigamiSort, AppColumn",
    members: "",
  },
  "sort-header-aliased-composer": {
    imports: `import { Directive } from "@angular/core";
import { OrigamiSort, OrigamiSortHeader } from "@loozo/origami-ui/sort";
@Directive({ selector: "th[appSortColumn]", hostDirectives: [{ directive: OrigamiSortHeader, inputs: ["column: sortColumn"] }] })
export class AppSortColumn {}`,
    directives: "OrigamiSort, AppSortColumn",
    members: "",
  },
  fieldset: {
    imports: `import { FormField, form, validate } from "@angular/forms/signals";
import { OrigamiFieldset, OrigamiFieldsetLegend, OrigamiFieldsetDescription, OrigamiFieldsetError, OrigamiFieldsetState } from "@loozo/origami-ui/fieldset";`,
    directives:
      "FormField, OrigamiFieldset, OrigamiFieldsetLegend, OrigamiFieldsetDescription, OrigamiFieldsetError",
    members: `
  readonly model = signal({ address: { street: "", city: "" }, newsletter: false });
  readonly checkout = form(this.model, (path) => { validate(path.address, () => null); });
  readonly plain = signal({ street: "" });
  booleanOutput(value: boolean): void { void value; }
  numberOutput(value: number): void { void value; }
  observeState(state: OrigamiFieldsetState): void { void state; }`,
  },
  "checkbox-group": {
    imports: `import { FormField, form, minLength } from "@angular/forms/signals";
import { OrigamiCheckboxGroup, OrigamiCheckboxGroupItem, OrigamiCheckboxGroupParent, OrigamiCheckboxGroupState } from "@loozo/origami-ui/checkbox-group";
import { OrigamiCheckboxState } from "@loozo/origami-ui/checkbox";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiCheckboxGroup, OrigamiCheckboxGroupItem, OrigamiCheckboxGroupParent, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly picks = signal<readonly string[]>([]);
  readonly text = signal("olive");
  readonly maybe = signal<string | undefined>("olive");
  readonly model = signal<{ toppings: string[]; frozen: readonly string[]; name: string; counts: number[] }>({ toppings: [], frozen: [], name: "", counts: [] });
  readonly form = form(this.model, (path) => { minLength(path.toppings, 1); });
  touched(): void {}
  picksOutput(value: readonly string[]): void { void value; }
  wrongOutput(value: string[]): void { void value; }
  observeState(state: OrigamiCheckboxGroupState): void { void state; }
  observeCheckbox(state: OrigamiCheckboxState): void { void state; }`,
  },
  tree: {
    imports: `import { FormField, form, minLength, required } from "@angular/forms/signals";
import { OrigamiTreeSingle, OrigamiTreeMultiple, OrigamiTreeItem, OrigamiTreeGroup, OrigamiTreeItemToggle, OrigamiTreeState, OrigamiTreeItemState } from "@loozo/origami-ui/tree";
import { OrigamiPresenceState } from "@loozo/origami-ui/presence";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiTreeSingle, OrigamiTreeMultiple, OrigamiTreeItem, OrigamiTreeGroup, OrigamiTreeItemToggle, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly selected = signal<string | null>(null);
  readonly picks = signal<readonly string[]>([]);
  readonly open = signal<readonly string[]>([]);
  readonly maybe = signal<string | undefined>("docs");
  readonly model = signal<{ folder: string | null; folders: string[]; name: string; count: number }>({ folder: null, folders: [], name: "", count: 0 });
  readonly form = form(this.model, (path) => { required(path.folder); minLength(path.folders, 1); });
  touched(): void {}
  valueOutput(value: string | null): void { void value; }
  picksOutput(value: readonly string[]): void { void value; }
  wrongOutput(value: string[]): void { void value; }
  observeState(state: OrigamiTreeState): void { void state; }
  observeItem(state: OrigamiTreeItemState): void { void state; }
  observeGroup(state: OrigamiPresenceState): void { void state; }`,
  },
  color: {
    imports: `import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiColor, OrigamiColorArea, OrigamiColorAreaSlider, OrigamiColorAreaState, OrigamiColorAreaThumb, OrigamiColorField, OrigamiColorFieldInput, OrigamiColorFieldState, OrigamiColorPicker, OrigamiColorSlider, OrigamiColorSliderTrack, OrigamiColorSliderThumb, OrigamiColorPickerState, OrigamiColorSliderState, OrigamiColorSwatch, OrigamiColorSwatchGroup, OrigamiColorSwatchGroupState, OrigamiColorSwatchItem, type OrigamiColorChannel } from "@loozo/origami-ui/color";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiColorArea, OrigamiColorAreaSlider, OrigamiColorAreaThumb, OrigamiColorField, OrigamiColorFieldInput, OrigamiColorPicker, OrigamiColorSlider, OrigamiColorSliderTrack, OrigamiColorSliderThumb, OrigamiColorSwatch, OrigamiColorSwatchGroup, OrigamiColorSwatchItem, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly accent = signal<OrigamiColor | null>(null);
  readonly brand = OrigamiColor.hsb(210, 70, 40);
  readonly channel = signal<OrigamiColorChannel>("hue");
  readonly text = (color: OrigamiColor, channel: OrigamiColorChannel): string => String(color.get(channel));
  readonly model = signal<{ accent: OrigamiColor | null; name: string }>({ accent: null, name: "" });
  readonly form = form(this.model, (path) => { required(path.accent); });
  touched(): void {}
  committed(value: OrigamiColor | null): void { void value; }
  wrongOutput(value: OrigamiColor): void { void value; }
  observePicker(state: OrigamiColorPickerState): void { void state; }
  observeSlider(state: OrigamiColorSliderState): void { void state; }
  observeArea(state: OrigamiColorAreaState): void { void state; }
  observeField(state: OrigamiColorFieldState): void { void state; }
  observeSwatches(state: OrigamiColorSwatchGroupState): void { void state; }`,
  },
  "color-area-composer": {
    imports: `import { Directive, signal as axisSignal } from "@angular/core";
import { OrigamiColorAreaSlider, OrigamiColorAreaSliderOptions } from "@loozo/origami-ui/color";
@Directive({ selector: "[appBrightness]", hostDirectives: [{ directive: OrigamiColorAreaSlider, inputs: ["axis"] }], providers: [OrigamiColorAreaSliderOptions.provideExisting(() => AppBrightness)] })
export class AppBrightness implements OrigamiColorAreaSliderOptions { readonly axis = axisSignal<"y">("y"); }`,
    directives: "AppBrightness",
    members: "",
  },
  "color-area-composer-unexposed": {
    imports: `import { Directive } from "@angular/core";
import { OrigamiColorAreaSlider } from "@loozo/origami-ui/color";
@Directive({ selector: "[appAxis]", hostDirectives: [OrigamiColorAreaSlider] })
export class AppAxis {}`,
    directives: "AppAxis",
    members: "",
  },
  "checkbox-group-own-model": {
    imports: `import { booleanAttribute, inject, input, model } from "@angular/core";
import { FormField, form, type FormValueControl } from "@angular/forms/signals";
import { OrigamiCheckboxGroup, OrigamiCheckboxGroupItem, OrigamiCheckboxGroupOptions } from "@loozo/origami-ui/checkbox-group";
@Component({
  selector: "app-toppings",
  hostDirectives: [{ directive: OrigamiCheckboxGroup, outputs: ["touch"] }],
  providers: [OrigamiCheckboxGroupOptions.provideExisting(() => AppToppings)],
  template: "<ng-content />",
})
export class AppToppings implements OrigamiCheckboxGroupOptions, FormValueControl<readonly string[]> {
  readonly value = model<readonly string[]>([]);
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly #group = inject(OrigamiCheckboxGroup);
  focus(options?: FocusOptions): void { this.#group.focus(options); }
}`,
    directives: "FormField, AppToppings, OrigamiCheckboxGroupItem",
    members: `
  readonly model = signal<{ toppings: string[]; name: string }>({ toppings: [], name: "" });
  readonly form = form(this.model);
  touched(): void {}`,
  },
  autocomplete: {
    imports: `import { FormField, form } from "@angular/forms/signals";
import { OrigamiAutocomplete, OrigamiAutocompleteInput, OrigamiAutocompleteContent, OrigamiAutocompleteList, OrigamiAutocompleteItem, OrigamiAutocompleteState, OrigamiAutocompleteItemState } from "@loozo/origami-ui/autocomplete";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiAutocomplete, OrigamiAutocompleteInput, OrigamiAutocompleteContent, OrigamiAutocompleteList, OrigamiAutocompleteItem, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly text = signal("");
  readonly count = signal(1);
  readonly maybe = signal<string | null>(null);
  readonly model = signal<{ city: string; count: number }>({ city: "", count: 0 });
  readonly form = form(this.model);
  textOutput(value: string): void { void value; }
  touched(): void {}
  chosen(): void {}
  observeState(state: OrigamiAutocompleteState, item: OrigamiAutocompleteItemState): void { void state; void item; }`,
  },
  "autocomplete-composer": {
    imports: `import { inject } from "@angular/core";
import { FormField, form } from "@angular/forms/signals";
import { OrigamiAutocomplete, OrigamiAutocompleteInput } from "@loozo/origami-ui/autocomplete";
@Component({
  selector: "[appCitySearch]",
  hostDirectives: [{ directive: OrigamiAutocomplete, inputs: ["value", "disabled"], outputs: ["valueChange", "touch"] }],
  imports: [OrigamiAutocompleteInput],
  template: "<input ogAutocompleteInput aria-label='City' />",
})
export class AppCitySearch {
  readonly #autocomplete = inject(OrigamiAutocomplete);
  focus(options?: FocusOptions): void { this.#autocomplete.focus(options); }
}`,
    directives: "FormField, AppCitySearch",
    members: `
  readonly model = signal<{ city: string; count: number }>({ city: "", count: 0 });
  readonly form = form(this.model);`,
  },
  "hover-card": {
    imports: `import { OrigamiHoverCard, OrigamiHoverCardTrigger, OrigamiHoverCardContent, OrigamiHoverCardState, OrigamiHoverCardContentState } from "@loozo/origami-ui/hover-card";`,
    directives: "OrigamiHoverCard, OrigamiHoverCardTrigger, OrigamiHoverCardContent",
    members: `
  readonly shown = signal(false);
  readonly text = signal("shown");
  openOutput(value: boolean): void { void value; }
  observeState(state: OrigamiHoverCardState, content: OrigamiHoverCardContentState): void { void state; void content; }`,
  },
  "navigation-menu": {
    imports: `import { OrigamiNavigationMenu, OrigamiNavigationMenuItem, OrigamiNavigationMenuTrigger, OrigamiNavigationMenuPanel, OrigamiNavigationMenuLink, OrigamiNavigationMenuState } from "@loozo/origami-ui/navigation-menu";`,
    directives:
      "OrigamiNavigationMenu, OrigamiNavigationMenuItem, OrigamiNavigationMenuTrigger, OrigamiNavigationMenuPanel, OrigamiNavigationMenuLink",
    members: `
  readonly open = signal<string | null>(null);
  readonly flag = signal(true);
  valueOutput(value: string | null): void { void value; }
  observeState(state: OrigamiNavigationMenuState, expanded: boolean, retained: boolean): void { void state; void expanded; void retained; }`,
  },
  carousel: {
    imports: `import { OrigamiCarousel, OrigamiCarouselViewport, OrigamiCarouselSlide, OrigamiCarouselPrevious, OrigamiCarouselNext, OrigamiCarouselPicker, OrigamiCarouselPickerItem, OrigamiCarouselRotation, OrigamiCarouselState } from "@loozo/origami-ui/carousel";`,
    directives:
      "OrigamiCarousel, OrigamiCarouselViewport, OrigamiCarouselSlide, OrigamiCarouselPrevious, OrigamiCarouselNext, OrigamiCarouselPicker, OrigamiCarouselPickerItem, OrigamiCarouselRotation",
    members: `
  readonly slide = signal<string | null>(null);
  readonly flag = signal(true);
  valueOutput(value: string | null): void { void value; }
  observeState(state: OrigamiCarouselState): void { void state; }`,
  },
  "password-field": {
    imports: `import { OrigamiPasswordField, OrigamiPasswordFieldInput, OrigamiPasswordFieldToggle, OrigamiPasswordFieldState } from "@loozo/origami-ui/password-field";`,
    directives: "OrigamiPasswordField, OrigamiPasswordFieldInput, OrigamiPasswordFieldToggle",
    members: `
  readonly shown = signal(false);
  readonly text = signal("shown");
  readonly busy = signal(false);
  visibleOutput(value: boolean): void { void value; }
  observeState(state: OrigamiPasswordFieldState): void { void state; }`,
  },
  rating: {
    imports: `import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiRating, OrigamiRatingItem, OrigamiRatingState } from "@loozo/origami-ui/rating";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives: "FormField, OrigamiRating, OrigamiRatingItem, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly score = signal<number | null>(null);
  readonly text = signal("3");
  readonly maybe = signal<number | undefined>(3);
  readonly model = signal<{ stars: number | null; whole: number; name: string }>({ stars: null, whole: 3, name: "" });
  readonly form = form(this.model, (path) => { required(path.stars); });
  touched(): void {}
  scoreOutput(value: number | null): void { void value; }
  wrongOutput(value: number): void { void value; }
  observePreview(value: number | null): void { void value; }
  observeState(state: OrigamiRatingState): void { void state; }`,
  },
  splitter: {
    imports: `import { OrigamiSplitter, OrigamiSplitterPanel, OrigamiSplitterHandle, OrigamiSplitterState, OrigamiSplitterPanelState, type OrigamiSplitterLayout } from "@loozo/origami-ui/splitter";`,
    directives: "OrigamiSplitter, OrigamiSplitterPanel, OrigamiSplitterHandle",
    members: `
  readonly layout = signal<OrigamiSplitterLayout>({});
  readonly sizes = signal<Record<string, string>>({});
  readonly axis = signal<"horizontal" | "vertical">("vertical");
  readonly maybe = signal<number | undefined>(25);
  committed(layout: OrigamiSplitterLayout): void { void layout; }
  wrongOutput(layout: number): void { void layout; }
  observeState(state: OrigamiSplitterState, panel: OrigamiSplitterPanelState): void { void state; void panel; }`,
  },
  reorder: {
    imports: `import { FormField, form, minLength } from "@angular/forms/signals";
import { OrigamiReorderList, OrigamiReorderItem, OrigamiReorderGrip, OrigamiReorderInstructions, OrigamiReorderMove, OrigamiReorderStatus, OrigamiReorderListState, type OrigamiReorderDirection, type OrigamiReorderMessages } from "@loozo/origami-ui/reorder";`,
    directives:
      "FormField, OrigamiReorderList, OrigamiReorderItem, OrigamiReorderGrip, OrigamiReorderInstructions, OrigamiReorderMove, OrigamiReorderStatus",
    members: `
  readonly ids = signal<readonly string[]>([]);
  readonly flags = signal<readonly boolean[]>([true, false]);
  readonly text = signal("a");
  readonly maybe = signal<string | undefined>("a");
  readonly record = signal({ id: "a" });
  readonly direction = signal<OrigamiReorderDirection>("down");
  readonly messages: OrigamiReorderMessages = { instructions: "", grabbed: () => "", moved: () => "", dropped: () => "", canceled: () => "" };
  readonly model = signal<{ ids: string[]; frozen: readonly string[]; counts: number[]; name: string; rows: { id: string }[] }>({ ids: [], frozen: [], counts: [], name: "", rows: [] });
  readonly form = form(this.model, (path) => { minLength(path.ids, 1); });
  touched(): void {}
  idsOutput(value: readonly string[]): void { void value; }
  countsOutput(value: readonly number[]): void { void value; }
  activeOutput(value: number | null): void { void value; }
  wrongOutput(value: string[]): void { void value; }
  observeState(state: OrigamiReorderListState): void { void state; }`,
  },
  "reorder-own-model": {
    imports: `import { booleanAttribute, inject, input, model } from "@angular/core";
import { FormField, form, type FormValueControl } from "@angular/forms/signals";
import { OrigamiReorderList, OrigamiReorderItem, OrigamiReorderListOptions } from "@loozo/origami-ui/reorder";
@Component({
  selector: "app-ticket-order",
  hostDirectives: [{ directive: OrigamiReorderList, outputs: ["touch"] }],
  providers: [OrigamiReorderListOptions.provideExisting(() => AppTicketOrder)],
  template: "<ng-content />",
})
export class AppTicketOrder implements OrigamiReorderListOptions<string>, FormValueControl<readonly string[]> {
  readonly value = model<readonly string[]>([]);
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly #list = inject<OrigamiReorderList<string>>(OrigamiReorderList);
  readonly messages = this.#list.messages;
  focus(options?: FocusOptions): void { this.#list.focus(options); }
}`,
    directives: "FormField, AppTicketOrder, OrigamiReorderItem",
    members: `
  readonly model = signal<{ tickets: string[]; name: string }>({ tickets: [], name: "" });
  readonly form = form(this.model);
  touched(): void {}`,
  },
  "query-field": {
    imports: `import { OrigamiQueryField, OrigamiQueryFieldInput, OrigamiQueryFieldContent, OrigamiQueryFieldSuggestion, OrigamiQueryFieldMessage, OrigamiQueryFieldErrors, type OrigamiQueryAnalysis, type OrigamiQuerySuggestion } from "@loozo/origami-ui/query-field";
interface ReportSuggestion extends OrigamiQuerySuggestion { readonly label: string; }`,
    directives:
      "OrigamiQueryField, OrigamiQueryFieldInput, OrigamiQueryFieldContent, OrigamiQueryFieldSuggestion, OrigamiQueryFieldMessage, OrigamiQueryFieldErrors",
    members: `
  readonly query = signal("");
  readonly analysis = signal<OrigamiQueryAnalysis<ReportSuggestion> | null>(null);
  labelOutput(value: string): void { void value; }
  caretOutput(value: number | null): void { void value; }
  searchOutput(value: string): void { void value; }`,
  },
  "scroll-area": {
    imports: `import { OrigamiScrollArea, OrigamiScrollAreaViewport, OrigamiScrollAreaContent, OrigamiScrollAreaScrollbar, OrigamiScrollAreaThumb, OrigamiScrollAreaState, type OrigamiScrollAreaOrientation } from "@loozo/origami-ui/scroll-area";`,
    directives:
      "OrigamiScrollArea, OrigamiScrollAreaViewport, OrigamiScrollAreaContent, OrigamiScrollAreaScrollbar, OrigamiScrollAreaThumb",
    members: `
  readonly axis = signal<OrigamiScrollAreaOrientation>("horizontal");
  readonly delay = signal(300);
  readonly diagonal = signal("diagonal");
  observeOverflow(overflow: boolean): void { void overflow; }
  observeState(state: OrigamiScrollAreaState): void { void state; }`,
  },
  avatar: {
    imports: `import { OrigamiAvatar, OrigamiAvatarImage, OrigamiAvatarFallback, OrigamiAvatarState, type OrigamiAvatarStatus } from "@loozo/origami-ui/avatar";`,
    directives: "OrigamiAvatar, OrigamiAvatarImage, OrigamiAvatarFallback",
    members: `
  readonly photo = signal<string | null | undefined>(undefined);
  readonly count = signal(1);
  observeStatus(status: OrigamiAvatarStatus): void { void status; }
  observeState(state: OrigamiAvatarState): void { void state; }`,
  },
  "radio-group": {
    imports: `import { FormField, form, required } from "@angular/forms/signals";
import { OrigamiRadioGroup, OrigamiRadioGroupItem, OrigamiRadioGroupIndicator } from "@loozo/origami-ui/radio-group";
import { OrigamiToolbar, OrigamiToolbarItem } from "@loozo/origami-ui/toolbar";
import { OrigamiField, OrigamiFieldLabel } from "@loozo/origami-ui/field";`,
    directives:
      "FormField, OrigamiRadioGroup, OrigamiRadioGroupItem, OrigamiRadioGroupIndicator, OrigamiToolbar, OrigamiToolbarItem, OrigamiField, OrigamiFieldLabel",
    members: `
  readonly speed = signal<string | null>(null);
  readonly model = signal<{ speed: string | null }>({ speed: null });
  readonly form = form(this.model, (path) => { required(path.speed); });
  touched(): void {}
  readonly wrongSpeed = signal(1);
  speedOutput(value: string | null): void { void value; }
  wrongOutput(value: number): void { void value; }`,
  },
};
const templates = [
  {
    name: "positive",
    family: "accordion",
    template: `<section ogAccordionSingle [(value)]="single" (valueChange)="singleOutput($event)"></section><section ogAccordionMultiple [(value)]="multiple" (valueChange)="multipleOutput($event)"></section>`,
  },
  {
    name: "single-input",
    family: "accordion",
    template: `<section ogAccordionSingle [value]="multiple()"></section>`,
    expected: {
      code: 2322,
      span: "value",
      message: /readonly string\[\].*not assignable to type 'string'/s,
    },
  },
  {
    name: "multiple-input",
    family: "accordion",
    template: `<section ogAccordionMultiple [value]="single()"></section>`,
    expected: {
      code: 2322,
      span: "value",
      message: /string \| null.*not assignable to type 'readonly string\[\]'/s,
    },
  },
  {
    name: "single-output",
    family: "accordion",
    template: `<section ogAccordionSingle (valueChange)="multipleOutput($event)"></section>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /string \| null.*not assignable to parameter of type 'readonly string\[\]'/s,
    },
  },
  {
    name: "multiple-output",
    family: "accordion",
    template: `<section ogAccordionMultiple (valueChange)="singleOutput($event)"></section>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /readonly string\[\].*not assignable to parameter of type 'string'/s,
    },
  },
  {
    name: "foundation-positive",
    family: "foundation",
    template: `<div ogPresence [(present)]="present"></div><section ogCollapsible (expandedChange)="expandedOutput($event)"><button ogCollapsibleTrigger [id]="'valid-id'">Valid</button></section>`,
  },
  {
    name: "presence-model",
    family: "foundation",
    template: `<div ogPresence [(present)]="wrongPresent"></div>`,
    expected: {
      code: 2322,
      span: "present",
      message: /Type 'string' is not assignable to type 'boolean'/,
    },
  },
  {
    name: "collapsible-output",
    family: "foundation",
    template: `<section ogCollapsible (expandedChange)="wrongOutput($event)"></section>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /Argument of type 'boolean' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "trigger-id",
    family: "foundation",
    template: `<section ogCollapsible><button ogCollapsibleTrigger [id]="4">Wrong ID</button></section>`,
    expected: {
      code: 2322,
      span: "id",
      message: /Type 'number' is not assignable to type 'string'/,
    },
  },
  {
    name: "toggle-positive",
    family: "toggle",
    template: `<button ogToggle #bold="ogToggle" [(checked)]="checked" disabled focusableWhenDisabled id="bold" (checkedChange)="checkedOutput($event)" (touch)="touched()" (click)="observeToggle(bold.state)">Valid</button><div ogField><label ogFieldLabel>Bold</label><button ogToggle [formField]="form.bold">B</button></div>`,
  },
  {
    name: "toggle-model",
    family: "toggle",
    template: `<button ogToggle [(checked)]="wrongChecked">Wrong model</button>`,
    expected: {
      code: 2322,
      span: "checked",
      message: /Type 'string' is not assignable to type 'boolean'/,
    },
  },
  {
    name: "toggle-pressed-removed",
    family: "toggle",
    template: `<button ogToggle [pressed]="true">Removed model</button>`,
    expected: {
      code: -998002,
      span: `[pressed]="true"`,
      message: /Can't bind to 'pressed' since it isn't a known property of 'button'/,
    },
  },
  {
    name: "toggle-form-state-input",
    family: "toggle",
    template: `<button ogToggle [required]="true">Bold</button>`,
    expected: {
      code: -998002,
      span: `[required]="true"`,
      message: /Can't bind to 'required' since it isn't a known property of 'button'/,
    },
  },
  {
    name: "toggle-output",
    family: "toggle",
    template: `<button ogToggle (checkedChange)="wrongOutput($event)">Wrong output</button>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /Argument of type 'boolean' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "tabs-positive",
    family: "tabs",
    template: `<section ogTabs [(value)]="selected" orientation="vertical" activation="manual" disabled (valueChange)="valueOutput($event)"><div ogTabsList aria-label="Sections"><button ogTabsTrigger value="one" disabled>One</button></div><div ogTabsPanel value="one">One</div></section>`,
  },
  {
    name: "tabs-indicator-positive",
    family: "tabs",
    template: `<section ogTabs value="one"><div ogTabsList aria-label="Sections"><button ogTabsTrigger value="one">One</button><span ogTabsIndicator></span></div></section>`,
  },
  {
    name: "tabs-indicator-input",
    family: "tabs",
    template: `<section ogTabs><div ogTabsList aria-label="Sections"><span ogTabsIndicator [value]="'one'"></span></div></section>`,
    expected: {
      code: -998002,
      span: `[value]="'one'"`,
      message: /Can't bind to 'value' since it isn't a known property of 'span'/,
    },
  },
  {
    name: "tabs-model",
    family: "tabs",
    template: `<section ogTabs [(value)]="wrongSelected"></section>`,
    expected: {
      code: 2322,
      span: "value",
      message: /Type 'number' is not assignable to type 'string'/,
    },
  },
  {
    name: "tabs-output",
    family: "tabs",
    template: `<section ogTabs (valueChange)="wrongOutput($event)"></section>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /Argument of type 'string \| null' is not assignable to parameter of type 'number'/,
    },
  },
  {
    name: "tabs-orientation",
    family: "tabs",
    template: `<section ogTabs orientation="diagonal"></section>`,
    expected: {
      code: 2322,
      span: "orientation",
      message: /Type '"diagonal"' is not assignable to type 'OrigamiTabsOrientation'/,
    },
  },
  {
    name: "tabs-activation",
    family: "tabs",
    template: `<section ogTabs activation="auto"></section>`,
    expected: {
      code: 2322,
      span: "activation",
      message: /Type '"auto"' is not assignable to type 'OrigamiTabsActivation'/,
    },
  },
  {
    name: "toggle-group-positive",
    family: "toggle-group",
    template: `<div ogToggleGroupSingle [(value)]="alignment" orientation="vertical" deselectable disabled (valueChange)="alignmentOutput($event)"><button ogToggleGroupItem value="start" disabled>Start</button></div><div ogToggleGroupMultiple [(value)]="marks" (valueChange)="marksOutput($event)"><button ogToggleGroupItem value="bold" id="bold">Bold</button><button ogToggleGroupItem value="italic" [id]="'italic'">Italic</button></div>`,
  },
  {
    name: "toggle-group-form-positive",
    family: "toggle-group",
    template: `<div ogField><span ogFieldLabel>Alignment</span><div ogToggleGroupSingle #alignmentGroup="ogToggleGroupSingle" [formField]="form.alignment" (touch)="touched()" (click)="alignmentGroup.focus({ preventScroll: true })"><button ogToggleGroupItem value="start">Start</button></div></div><div ogField><span ogFieldLabel>Marks</span><div ogToggleGroupMultiple #marksGroup="ogToggleGroupMultiple" [formField]="form.marks" (touch)="touched()" (click)="marksGroup.focus()"><button ogToggleGroupItem value="bold">Bold</button></div></div><div ogToggleGroupMultiple [formField]="form.frozen"></div>`,
  },
  {
    name: "toggle-group-form-model",
    family: "toggle-group",
    template: `<div ogToggleGroupSingle [formField]="form.marks"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /Type 'string\[\]' is not assignable to type 'string'/,
    },
  },
  {
    name: "toggle-group-form-state-input",
    family: "toggle-group",
    template: `<div ogToggleGroupMultiple [required]="true"></div>`,
    expected: {
      code: -998002,
      span: `[required]="true"`,
      message: /Can't bind to 'required' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "toggle-group-single-model",
    family: "toggle-group",
    template: `<div ogToggleGroupSingle [(value)]="marks"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /Type 'readonly string\[\]' is not assignable to type 'string'/,
    },
  },
  {
    name: "toggle-group-multiple-output",
    family: "toggle-group",
    template: `<div ogToggleGroupMultiple (valueChange)="wrongOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message:
        /Argument of type 'readonly string\[\]' is not assignable to parameter of type 'number'/,
    },
  },
  {
    name: "toggle-group-orientation",
    family: "toggle-group",
    template: `<div ogToggleGroupMultiple orientation="diagonal"></div>`,
    expected: {
      code: 2322,
      span: "orientation",
      message: /Type '"diagonal"' is not assignable to type 'OrigamiToggleGroupOrientation'/,
    },
  },
  {
    name: "toggle-group-indicator-positive",
    family: "toggle-group",
    template: `<div ogToggleGroupSingle aria-label="Alignment"><button ogToggleGroupItem value="start">Start</button><span ogToggleGroupIndicator></span></div><div ogToggleGroupMultiple aria-label="Marks"><span ogToggleGroupIndicator></span></div>`,
  },
  {
    name: "toggle-group-indicator-input",
    family: "toggle-group",
    template: `<div ogToggleGroupSingle aria-label="Alignment"><span ogToggleGroupIndicator [orientation]="'vertical'"></span></div>`,
    expected: {
      code: -998002,
      span: `[orientation]="'vertical'"`,
      message: /Can't bind to 'orientation' since it isn't a known property of 'span'/,
    },
  },
  {
    name: "toggle-group-multiple-deselectable",
    family: "toggle-group",
    template: `<div ogToggleGroupMultiple [deselectable]="true"></div>`,
    expected: {
      code: -998002,
      span: '[deselectable]="true"',
      message: /Can't bind to 'deselectable' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "toolbar-positive",
    family: "toolbar",
    template: `<div ogToolbar orientation="vertical" aria-label="Editing"><button ogToolbarItem disabled focusableWhenDisabled>Undo</button><button ogToolbarToggle #spelling="ogToolbarToggle" [(checked)]="checked" [disabled]="false" focusableWhenDisabled id="spelling" (click)="observeToggle(spelling.state)">Spell check</button><span ogPopover><button ogToolbarPopoverTrigger id="insert" disabled focusableWhenDisabled>Insert</button></span><div ogMenu><button ogToolbarMenuTrigger #more="ogToolbarMenuTrigger" id="more" disabled focusableWhenDisabled (click)="observeMenu(more.state)">More</button></div><div ogToggleGroupMultiple [(value)]="marks"><button ogToggleGroupItem value="bold" focusableWhenDisabled>Bold</button></div></div>`,
  },
  {
    name: "toolbar-toggle-model",
    family: "toolbar",
    template: `<div ogToolbar aria-label="Editing"><button ogToolbarToggle [(checked)]="wrongChecked">Spell check</button></div>`,
    expected: {
      code: 2322,
      span: "checked",
      message: /Type 'string' is not assignable to type 'boolean'/,
    },
  },
  {
    name: "toolbar-toggle-state",
    family: "toolbar",
    template: `<div ogToolbar aria-label="Editing"><button ogToolbarToggle #spelling="ogToolbarToggle" (click)="observeString(spelling.state)">Spell check</button></div>`,
    expected: {
      code: 2345,
      span: "state",
      message: /'OrigamiToggleState' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "toolbar-popover-trigger-id",
    family: "toolbar",
    template: `<div ogToolbar aria-label="Editing"><span ogPopover><button ogToolbarPopoverTrigger [id]="4">Insert</button></span></div>`,
    expected: {
      code: 2322,
      span: "id",
      message: /Type 'number' is not assignable to type 'string'/,
    },
  },
  {
    name: "toolbar-menu-trigger-id",
    family: "toolbar",
    template: `<div ogToolbar aria-label="Editing"><div ogMenu><button ogToolbarMenuTrigger [id]="4">More</button></div></div>`,
    expected: {
      code: 2322,
      span: "id",
      message: /Type 'number' is not assignable to type 'string'/,
    },
  },
  {
    name: "toolbar-menu-trigger-state",
    family: "toolbar",
    template: `<div ogToolbar aria-label="Editing"><div ogMenu><button ogToolbarMenuTrigger #more="ogToolbarMenuTrigger" (click)="observeString(more.state)">More</button></div></div>`,
    expected: {
      code: 2345,
      span: "state",
      message: /'OrigamiMenuState' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "menubar-positive",
    family: "menubar",
    template: `<div ogMenubar #bar="ogMenubar" aria-label="Editor"><div ogMenu><button ogMenubarTrigger #file="ogMenubarTrigger" id="file" [disabled]="locked()" focusableWhenDisabled (click)="observeMenu(file.state)">File</button><div ogMenuContent><button ogMenuItem>New</button></div></div></div>`,
  },
  {
    name: "menubar-trigger-id",
    family: "menubar",
    template: `<div ogMenubar aria-label="Editor"><div ogMenu><button ogMenubarTrigger [id]="4">File</button></div></div>`,
    expected: {
      code: 2322,
      span: "id",
      message: /Type 'number' is not assignable to type 'string'/,
    },
  },
  {
    name: "menubar-trigger-state",
    family: "menubar",
    template: `<div ogMenubar aria-label="Editor"><div ogMenu><button ogMenubarTrigger #file="ogMenubarTrigger" (click)="observeString(file.state)">File</button></div></div>`,
    expected: {
      code: 2345,
      span: "state",
      message: /'OrigamiMenuState' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "context-menu-positive",
    family: "context-menu",
    template: `<div ogMenu><div ogContextMenuTrigger #area="ogContextMenuTrigger" (click)="observeMenu(area.state)">Canvas</div><div ogMenuContent aria-label="Canvas actions"><button ogMenuItem>Paste</button></div></div>`,
  },
  {
    name: "context-menu-state",
    family: "context-menu",
    template: `<div ogMenu><div ogContextMenuTrigger #area="ogContextMenuTrigger" (click)="observeString(area.state)">Canvas</div></div>`,
    expected: {
      code: 2345,
      span: "state",
      message: /'OrigamiMenuState' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "button-positive",
    family: "button",
    template: `<button ogButton [disabled]="saving()" focusableWhenDisabled>Save</button>`,
  },
  {
    name: "tooltip-positive",
    family: "tooltip",
    template: `<span ogTooltip #tooltip="ogTooltip" [(open)]="open" disabled [openDelay]="200" (openChange)="openOutput($event)"><button ogButton ogTooltipTrigger [disabled]="true" focusableWhenDisabled aria-label="Save" (click)="observeTooltip(tooltip.state)">S</button><span ogTooltipContent #content="ogTooltipContent" id="hint" side="block-end" align="end" [gap]="6" (click)="observeContent(content.state)">Saves the draft</span></span><span ogTooltip><button ogToggle ogTooltipTrigger [(checked)]="checked" aria-label="Bold">B</button><span ogTooltipContent>Bold text</span></span>`,
  },
  {
    name: "tooltip-model",
    family: "tooltip",
    template: `<span ogTooltip [(open)]="wrongOpen"></span>`,
    expected: {
      code: 2322,
      span: "open",
      message: /Type 'string' is not assignable to type 'boolean'/,
    },
  },
  {
    name: "tooltip-open-delay",
    family: "tooltip",
    template: `<span ogTooltip [openDelay]="'fast'"></span>`,
    expected: {
      code: 2322,
      span: "openDelay",
      message: /Type 'string' is not assignable to type 'number'/,
    },
  },
  {
    name: "tooltip-side",
    family: "tooltip",
    template: `<span ogTooltip><span ogTooltipContent side="top"></span></span>`,
    expected: {
      code: 2322,
      span: "side",
      message: /Type '"top"' is not assignable to type 'OrigamiTooltipSide'/,
    },
  },
  {
    name: "tooltip-trigger-input",
    family: "tooltip",
    template: `<span ogTooltip><button ogTooltipTrigger [openDelay]="0">T</button></span>`,
    expected: {
      code: -998002,
      span: `[openDelay]="0"`,
      message: /Can't bind to 'openDelay' since it isn't a known property of 'button'/,
    },
  },
  {
    name: "tooltip-content-state",
    family: "tooltip",
    template: `<span ogTooltip><span ogTooltipContent #content="ogTooltipContent" (click)="observeString(content.state)"></span></span>`,
    expected: {
      code: 2345,
      span: "state",
      message: /'OrigamiTooltipContentState' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "toolbar-orientation",
    family: "toolbar",
    template: `<div ogToolbar orientation="diagonal"></div>`,
    expected: {
      code: 2322,
      span: "orientation",
      message: /Type '"diagonal"' is not assignable to type 'OrigamiToolbarOrientation'/,
    },
  },
  {
    name: "radio-group-positive",
    family: "radio-group",
    template: `<div ogRadioGroup [(value)]="speed" disabled aria-label="Speed" (valueChange)="speedOutput($event)"><button ogRadioGroupItem value="standard" disabled>Standard</button></div><div ogToolbar aria-label="Text"><button ogToolbarItem>Copy</button><div ogRadioGroup [(value)]="speed" aria-label="Alignment"><button ogRadioGroupItem value="left">Left</button></div></div><div ogField><span ogFieldLabel>Speed</span><div ogRadioGroup #speedGroup="ogRadioGroup" [formField]="form.speed" (touch)="touched()" (click)="speedGroup.focus()"><button ogRadioGroupItem value="standard">Standard</button></div></div>`,
  },
  {
    name: "radio-group-indicator-positive",
    family: "radio-group",
    template: `<div ogRadioGroup aria-label="Speed"><button ogRadioGroupItem value="standard">Standard</button><span ogRadioGroupIndicator></span></div>`,
  },
  {
    name: "radio-group-indicator-input",
    family: "radio-group",
    template: `<div ogRadioGroup aria-label="Speed"><span ogRadioGroupIndicator [value]="'standard'"></span></div>`,
    expected: {
      code: -998002,
      span: `[value]="'standard'"`,
      message: /Can't bind to 'value' since it isn't a known property of 'span'/,
    },
  },
  {
    name: "radio-group-form-state-input",
    family: "radio-group",
    template: `<div ogRadioGroup [invalid]="true"></div>`,
    expected: {
      code: -998002,
      span: `[invalid]="true"`,
      message: /Can't bind to 'invalid' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "radio-group-model",
    family: "radio-group",
    template: `<div ogRadioGroup [(value)]="wrongSpeed"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /Type 'number' is not assignable to type 'string'/,
    },
  },
  {
    name: "radio-group-output",
    family: "radio-group",
    template: `<div ogRadioGroup (valueChange)="wrongOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /Argument of type 'string \| null' is not assignable to parameter of type 'number'/,
    },
  },
  {
    name: "radio-group-orientation",
    family: "radio-group",
    template: `<div ogRadioGroup [orientation]="'vertical'"></div>`,
    expected: {
      code: -998002,
      span: `[orientation]="'vertical'"`,
      message: /Can't bind to 'orientation' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "field-positive",
    family: "field",
    template: `<div ogField #field="ogField" (click)="observeField(field.state)"><label ogFieldLabel id="email-label">Email</label><input ogFieldControl id="email" type="email" [formField]="form.email" /><p ogFieldDescription [id]="'email-hint'">Hint</p>@if (field.state.errorsShown()) {<p ogFieldError>{{ field.state.errors()[0]?.message }}</p>}</div>`,
  },
  {
    name: "field-control-id",
    family: "field",
    template: `<div ogField><input ogFieldControl [id]="4" [formField]="form.email" /></div>`,
    expected: {
      code: 2322,
      span: "id",
      message: /Type 'number' is not assignable to type 'string'/,
    },
  },
  {
    name: "field-root-input",
    family: "field",
    template: `<div ogField [disabled]="true"></div>`,
    expected: {
      code: -998002,
      span: `[disabled]="true"`,
      message: /Can't bind to 'disabled' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "field-state",
    family: "field",
    template: `<div ogField #field="ogField" (click)="observeString(field.state)"></div>`,
    expected: {
      code: 2345,
      span: "state",
      message: /'OrigamiFieldState' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "boolean-controls-positive",
    family: "boolean-controls",
    template: `<button ogCheckbox #remember="ogCheckbox" [(checked)]="checked" [(mixed)]="mixed" disabled focusableWhenDisabled id="remember" aria-label="Remember me" (checkedChange)="checkedOutput($event)" (mixedChange)="checkedOutput($event)" (touch)="touched()" (click)="observeCheckbox(remember.state)"></button><div ogField><button ogCheckbox [formField]="form.terms"></button><label ogFieldLabel>Terms</label></div><div ogField><label ogFieldLabel>Notify</label><button ogSwitch #notify="ogSwitch" [formField]="form.notify" (click)="observeSwitch(notify.state)"></button></div>`,
  },
  {
    name: "checkbox-model",
    family: "boolean-controls",
    template: `<button ogCheckbox [(checked)]="wrongChecked"></button>`,
    expected: {
      code: 2322,
      span: "checked",
      message: /Type 'string' is not assignable to type 'boolean'/,
    },
  },
  {
    name: "checkbox-mixed-model",
    family: "boolean-controls",
    template: `<button ogCheckbox [(mixed)]="wrongMixed"></button>`,
    expected: {
      code: 2322,
      span: "mixed",
      message: /Type 'string' is not assignable to type 'boolean'/,
    },
  },
  {
    name: "switch-output",
    family: "boolean-controls",
    template: `<button ogSwitch (checkedChange)="wrongOutput($event)"></button>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /Argument of type 'boolean' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "checkbox-state",
    family: "boolean-controls",
    template: `<button ogCheckbox #terms="ogCheckbox" (click)="observeString(terms.state)"></button>`,
    expected: {
      code: 2345,
      span: "state",
      message: /'OrigamiCheckboxState' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "checkbox-form-state-input",
    family: "boolean-controls",
    template: `<button ogCheckbox [invalid]="true"></button>`,
    expected: {
      code: -998002,
      span: `[invalid]="true"`,
      message: /Can't bind to 'invalid' since it isn't a known property of 'button'/,
    },
  },
  {
    name: "switch-host",
    family: "boolean-controls",
    template: `<div ogSwitch [checked]="true"></div>`,
    expected: {
      code: -998002,
      span: `[checked]="true"`,
      message: /Can't bind to 'checked' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "dialog-positive",
    family: "dialog",
    template: `<div ogDialog #dialog="ogDialog" [(open)]="open" dismissible (openChange)="openOutput($event)"><button ogDialogTrigger id="filters-trigger" disabled focusableWhenDisabled>Filters</button><dialog ogDialogContent #content="ogDialogContent" [returnFocus]="null" (close)="observeDialog(dialog.state); observeContent(content.state)"><h2 ogDialogTitle id="filters-title">Filters</h2><p ogDialogDescription>Narrow the list.</p><button ogDialogClose disabled focusableWhenDisabled>Done</button></dialog></div>`,
  },
  {
    name: "alert-dialog-positive",
    family: "dialog",
    template: `<div ogAlertDialog #alert="ogAlertDialog" [(open)]="open" [dismissible]="false" (openChange)="openOutput($event)"><dialog ogDialogContent (close)="observeDialog(alert.state)"><h2 ogDialogTitle>Delete invoice?</h2><button ogDialogClose autofocus>Cancel</button></dialog></div>`,
  },
  {
    name: "alert-dialog-model",
    family: "dialog",
    template: `<div ogAlertDialog [(open)]="wrongOpen"></div>`,
    expected: {
      code: 2322,
      span: "open",
      message: /Type 'string' is not assignable to type 'boolean'/,
    },
  },
  {
    name: "dialog-model",
    family: "dialog",
    template: `<div ogDialog [(open)]="wrongOpen"></div>`,
    expected: {
      code: 2322,
      span: "open",
      message: /Type 'string' is not assignable to type 'boolean'/,
    },
  },
  {
    name: "dialog-content-state",
    family: "dialog",
    template: `<div ogDialog><dialog ogDialogContent #content="ogDialogContent" (close)="observeString(content.state)"></dialog></div>`,
    expected: {
      code: 2345,
      span: "state",
      message: /'OrigamiDialogContentState' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "dialog-swipe-positive",
    family: "dialog",
    template: `<div ogDialog><dialog ogDialogContent><header ogDialogSwipeHandle direction="inline-end" #handle="ogDialogSwipeHandle" (click)="observeHandle(handle)"></header><div ogDialogSwipeHandle [direction]="edge()"></div></dialog></div><div ogDialog><dialog ogDialogContent ogDialogSwipeHandle direction="down"></dialog></div>`,
  },
  {
    name: "dialog-swipe-direction",
    family: "dialog",
    template: `<div ogDialog><dialog ogDialogContent><header ogDialogSwipeHandle direction="north"></header></dialog></div>`,
    expected: {
      code: 2322,
      span: "direction",
      message: /Type '"north"' is not assignable to type 'OrigamiDialogSwipeDirection'/,
    },
  },
  {
    name: "dialog-swipe-direction-missing",
    family: "dialog",
    template: `<div ogDialog><dialog ogDialogContent><header ogDialogSwipeHandle></header></dialog></div>`,
    expected: {
      code: -998008,
      span: "header",
      message:
        /Required input 'direction' from directive OrigamiDialogSwipeHandle must be specified/,
    },
  },
  {
    name: "dialog-swipe-exposed-positive",
    family: "dialog-swipe-exposed",
    template: `<div ogDialog><dialog ogDialogContent><header appSheetHandle direction="down"></header></dialog></div>`,
  },
  {
    name: "dialog-swipe-composer-unexposed",
    family: "dialog-swipe-composer",
    template: `<div ogDialog><dialog ogDialogContent><header appSheetHandle></header></dialog></div>`,
    expected: {
      code: -992019,
      span: "OrigamiDialogSwipeHandle",
      message:
        /Required input 'direction' from host directive OrigamiDialogSwipeHandle must be exposed/,
      inImports: true,
    },
  },
  {
    name: "dialog-content-host",
    family: "dialog",
    template: `<div ogDialog><div ogDialogContent [returnFocus]="null"></div></div>`,
    expected: {
      code: -998002,
      span: `[returnFocus]="null"`,
      message: /Can't bind to 'returnFocus' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "calendar-positive",
    family: "calendar",
    template: `<div ogCalendar #cal="ogCalendar" [(value)]="day" (valueChange)="dayOutput($event)" [(month)]="month" (monthChange)="monthOutput($event)" minDate="2026-01-01" [maxDate]="null" [dateDisabled]="weekend" [weekStart]="7" locale="en-GB" today="2026-10-27" fixedWeeks disabled readonly (click)="cal.focus({ preventScroll: true }); dayOutput(cal.state.value()); observeMonth(cal.state.month()); observeWeeks(cal.state.weeks())"><button ogCalendarPrevious aria-label="Previous month"></button><h2 ogCalendarHeading id="heading">{{ cal.state.heading() }}</h2><button ogCalendarNext aria-label="Next month"></button><table ogCalendarGrid><tbody>@for (week of cal.state.weeks(); track $index) {<tr>@for (day of week; track day.date) {<td ogCalendarCell [date]="day.date">{{ day.label }}</td>}</tr>}</tbody></table></div>`,
  },
  {
    name: "calendar-form-positive",
    family: "calendar",
    template: `<div ogField><span ogFieldLabel>Day</span><div ogCalendar #cal="ogCalendar" [formField]="form.day" minDate="2026-01-01" [maxDate]="day()" (touch)="touched()" (click)="cal.focus(); dayOutput(cal.value())"><table ogCalendarGrid></table></div></div>`,
  },
  {
    name: "calendar-form-number",
    family: "calendar",
    template: `<div ogCalendar [formField]="form.count"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /number \| null.*not assignable to type 'string \| null'/s,
    },
  },
  {
    name: "calendar-form-min",
    family: "calendar",
    template: `<div ogCalendar [min]="day()"></div>`,
    expected: {
      code: -998002,
      span: '[min]="day()"',
      message: /Can't bind to 'min' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "calendar-value",
    family: "calendar",
    template: `<div ogCalendar [(value)]="count"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /number \| null.*not assignable to type 'string \| null'/s,
    },
  },
  {
    name: "calendar-week-start",
    family: "calendar",
    template: `<div ogCalendar [weekStart]="0"></div>`,
    expected: {
      code: 2322,
      span: "weekStart",
      message: /Type '0' is not assignable/,
    },
  },
  {
    name: "calendar-cell-date",
    family: "calendar",
    template: `<div ogCalendar><table ogCalendarGrid><tr><td ogCalendarCell></td></tr></table></div>`,
    expected: {
      code: -998008,
      span: "td",
      message: /Required input 'date' from directive OrigamiCalendarCell must be specified/,
    },
  },
  {
    name: "calendar-state-weeks",
    family: "calendar",
    template: `<div ogCalendar #cal="ogCalendar" (click)="dayOutput(cal.state.weeks())"></div>`,
    expected: {
      code: 2345,
      span: "weeks",
      message: /not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "calendar-multiple-positive",
    family: "calendar",
    template: `<div ogCalendarMultiple #cal="ogCalendarMultiple" [(value)]="days" (valueChange)="daysOutput($event)" [(month)]="month" minDate="2026-01-01" [maxDate]="null" [dateDisabled]="weekend" [weekStart]="1" locale="en-GB" today="2026-10-27" fixedWeeks disabled readonly (click)="cal.focus(); daysOutput(cal.state.value()); observeMonth(cal.state.month()); observeWeeks(cal.state.weeks())"><button ogCalendarPrevious aria-label="Previous month"></button><h2 ogCalendarHeading>{{ cal.state.heading() }}</h2><button ogCalendarNext aria-label="Next month"></button><table ogCalendarGrid><tbody>@for (week of cal.state.weeks(); track $index) {<tr>@for (day of week; track day.date) {<td ogCalendarCell [date]="day.date">{{ day.label }}</td>}</tr>}</tbody></table></div>`,
  },
  {
    name: "calendar-range-positive",
    family: "calendar",
    template: `<div ogCalendarRange #cal="ogCalendarRange" [(value)]="period" (valueChange)="periodOutput($event)" [(month)]="month" minDate="2026-01-01" [dateDisabled]="weekend" today="2026-10-27" (click)="cal.focus(); periodOutput(cal.state.value()); anchorOutput(cal.state.anchor())"><table ogCalendarGrid><tbody>@for (week of cal.state.weeks(); track $index) {<tr>@for (day of week; track day.date) {<td ogCalendarCell [date]="day.date">{{ day.label }}</td>}</tr>}</tbody></table></div>`,
  },
  {
    name: "calendar-multiple-form-positive",
    family: "calendar",
    template: `<div ogField><span ogFieldLabel>Days</span><div ogCalendarMultiple [formField]="form.days" minDate="2026-01-01" (touch)="touched()"><table ogCalendarGrid></table></div></div><div ogField><span ogFieldLabel>Period</span><div ogCalendarRange [formField]="form.period" [maxDate]="day()" (touch)="touched()"><table ogCalendarGrid></table></div></div>`,
  },
  {
    name: "calendar-multiple-form-day",
    family: "calendar",
    template: `<div ogCalendarMultiple [formField]="form.day"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /string \| null.*not assignable to type 'readonly string\[\]'/s,
    },
  },
  {
    name: "calendar-range-form-day",
    family: "calendar",
    template: `<div ogCalendarRange [formField]="form.day"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /string.*not assignable to type 'OrigamiDateRange'/s,
    },
  },
  {
    name: "calendar-multiple-value",
    family: "calendar",
    template: `<div ogCalendarMultiple [(value)]="day"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /not assignable to type 'readonly string\[\]'/,
    },
  },
  {
    name: "calendar-range-value",
    family: "calendar",
    template: `<div ogCalendarRange [(value)]="day"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /not assignable to type 'OrigamiDateRange'/,
    },
  },
  {
    name: "calendar-multiple-min",
    family: "calendar",
    template: `<div ogCalendarMultiple [min]="day()"></div>`,
    expected: {
      code: -998002,
      span: '[min]="day()"',
      message: /Can't bind to 'min' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "calendar-multiple-state-anchor",
    family: "calendar",
    template: `<div ogCalendarMultiple #cal="ogCalendarMultiple" (click)="anchorOutput(cal.state.anchor())"></div>`,
    expected: {
      code: 2339,
      span: "anchor",
      message: /Property 'anchor' does not exist/,
    },
  },
  {
    name: "calendar-views-positive",
    family: "calendar",
    template: `<div ogCalendar #cal="ogCalendar" [(view)]="view" (viewChange)="viewOutput($event)" columns="4" (click)="viewOutput(cal.state.view()); observePeriods(cal.state.months()); observePeriods(cal.state.years())"><table ogCalendarGrid><tbody>@for (row of cal.state.years(); track $index) {<tr>@for (year of row; track year.date) {<td ogCalendarCell [date]="year.date">{{ year.label }}</td>}</tr>}</tbody></table></div><div ogCalendarMultiple #several="ogCalendarMultiple" [(view)]="view" [columns]="3" (click)="viewOutput(several.state.view())"></div><div ogCalendarRange #range="ogCalendarRange" view="months" (click)="observePeriods(range.state.months())"></div>`,
  },
  {
    name: "calendar-view",
    family: "calendar",
    template: `<div ogCalendar view="weeks"></div>`,
    expected: {
      code: 2322,
      span: "view",
      message: /"weeks"' is not assignable to type '"days" \| "months" \| "years"'/,
    },
  },
  {
    name: "calendar-view-output",
    family: "calendar",
    template: `<div ogCalendar (viewChange)="monthViewOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message:
        /"days" \| "months" \| "years"'.*not assignable to parameter of type '"months" \| "years"'/s,
    },
  },
  {
    name: "calendar-month-positive",
    family: "calendar",
    template: `<div ogMonthCalendar #cal="ogMonthCalendar" [(value)]="month" (valueChange)="monthOutput($event)" [(month)]="month" [(view)]="monthView" (viewChange)="monthViewOutput($event)" minMonth="2026-03" [maxMonth]="null" [monthDisabled]="weekend" locale="en-GB" today="2026-10-27" columns="4" disabled readonly (click)="cal.focus(); monthOutput(cal.state.value()); observeMonth(cal.state.month()); monthViewOutput(cal.state.view()); observePeriods(cal.state.months()); observePeriods(cal.state.years())"><button ogCalendarPrevious aria-label="Previous year"></button><h2 ogCalendarHeading>{{ cal.state.heading() }}</h2><button ogCalendarNext aria-label="Next year"></button><table ogCalendarGrid><tbody>@for (row of cal.state.months(); track $index) {<tr>@for (m of row; track m.date) {<td ogCalendarCell [date]="m.date">{{ m.label }}</td>}</tr>}</tbody></table></div>`,
  },
  {
    name: "calendar-month-form-positive",
    family: "calendar",
    template: `<div ogField><span ogFieldLabel>Start</span><div ogMonthCalendar #cal="ogMonthCalendar" [formField]="form.start" minMonth="2026-03" [maxMonth]="month()" (touch)="touched()" (click)="cal.focus(); monthOutput(cal.value())"><table ogCalendarGrid></table></div></div>`,
  },
  {
    name: "calendar-month-form-days",
    family: "calendar",
    template: `<div ogMonthCalendar [formField]="form.days"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /readonly string\[\].*not assignable to type 'string'/s,
    },
  },
  {
    name: "calendar-month-days-view",
    family: "calendar",
    template: `<div ogMonthCalendar [(view)]="view"></div>`,
    expected: {
      code: 2322,
      span: "view",
      message: /"days".*not assignable to type '"months" \| "years"'/s,
    },
  },
  {
    name: "calendar-month-min",
    family: "calendar",
    template: `<div ogMonthCalendar [min]="month()"></div>`,
    expected: {
      code: -998002,
      span: '[min]="month()"',
      message: /Can't bind to 'min' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "calendar-month-week-start",
    family: "calendar",
    template: `<div ogMonthCalendar [weekStart]="1"></div>`,
    expected: {
      code: -998002,
      span: '[weekStart]="1"',
      message: /Can't bind to 'weekStart' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "toast-positive",
    family: "toast",
    template: `<section [ogToastRegion]="toasts" #region="ogToastRegion" [duration]="8000" [limit]="2" aria-label="Notifications" (click)="observeRecords(region.state.toasts())"><ol>@for (toast of region.state.toasts(); track toast.id) {<li [ogToast]="toast" #item="ogToast" (click)="observeToast(item.state); observeKind(toast.data.kind); observeString(toast.id)">{{ toast.data.title }}<button ogToastClose disabled focusableWhenDisabled aria-label="Close">×</button></li>}</ol></section>`,
  },
  {
    name: "toast-data-field",
    family: "toast",
    template: `<section [ogToastRegion]="toasts" #region="ogToastRegion">@for (toast of region.state.toasts(); track toast.id) {<p [ogToast]="toast">{{ toast.data.titel }}</p>}</section>`,
    expected: {
      code: 2551,
      span: "titel",
      message: /Property 'titel' does not exist on type 'TypedToast'/,
    },
  },
  {
    name: "toast-region-inferred",
    family: "toast",
    template: `<section [ogToastRegion]="toasts" #region="ogToastRegion" (click)="observeOther(region.state.toasts())"></section>`,
    expected: {
      code: 2345,
      span: "toasts",
      message:
        /OrigamiToastRecord<TypedToast>\[\].*not assignable to parameter of type 'readonly OrigamiToastRecord<OtherToast>\[\]'/s,
    },
  },
  {
    name: "toast-region-toaster",
    family: "toast",
    template: `<section [ogToastRegion]="'notifications'"></section>`,
    expected: {
      code: 2322,
      span: "ogToastRegion",
      message: /'string' is not assignable to type 'OrigamiToaster/,
    },
  },
  {
    name: "slider-positive",
    family: "slider",
    template: `<div ogSlider #volumeSlider="ogSlider" [(value)]="volume" (valueChange)="numberOutput($event)" (valueCommit)="numberOutput($event)" [min]="0" [max]="100" [step]="5" disabled (touch)="touched()"><div ogSliderTrack><div ogSliderThumb aria-label="Volume" (click)="numberOutput(volumeSlider.state.value()); numberOutput(volumeSlider.state.percent()); observeBoolean(volumeSlider.state.dragging()); observeState(volumeSlider.state); observeCommits(volumeSlider.state.valueCommit); volumeSlider.focus()"></div></div></div><div ogField><span ogFieldLabel>Zoom</span><div ogSlider [formField]="form.zoom" [step]="10" (touch)="touched()"><div ogSliderTrack><div ogSliderThumb></div></div></div></div><div ogSlider [min]="undefined" [max]="null"></div><div ogSlider min="20" max="180" step="10" orientation="vertical" #levelSlider="ogSlider" (click)="observeOrientation(levelSlider.state.orientation())"></div><div ogSlider [orientation]="'horizontal'"></div>`,
  },
  {
    name: "slider-orientation",
    family: "slider",
    template: `<div ogSlider [orientation]="'diagonal'"></div>`,
    expected: {
      code: 2322,
      span: "orientation",
      message: /Type '"diagonal"' is not assignable to type 'OrigamiSliderOrientation'/,
    },
  },
  {
    name: "slider-model",
    family: "slider",
    template: `<div ogSlider [(value)]="label"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /Type 'string' is not assignable to type 'number'/,
    },
  },
  {
    name: "slider-output",
    family: "slider",
    template: `<div ogSlider (valueChange)="stringOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /Argument of type 'number' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "slider-commit-output",
    family: "slider",
    template: `<div ogSlider (valueCommit)="stringOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /Argument of type 'number' is not assignable to parameter of type 'string'/,
    },
  },
  {
    name: "slider-state-commit",
    family: "slider",
    template: `<div ogSlider #volumeSlider="ogSlider" (click)="volumeSlider.state.valueCommit.next(40)"></div>`,
    expected: {
      code: 2339,
      span: "next",
      message: /Property 'next' does not exist on type 'Observable<number>'/,
    },
  },
  {
    name: "slider-readonly-input",
    family: "slider",
    template: `<div ogSlider [readonly]="true"></div>`,
    expected: {
      code: -998002,
      span: `[readonly]="true"`,
      message: /Can't bind to 'readOnly' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "slider-thumb-state",
    family: "slider",
    template: `<div ogSlider><div ogSliderTrack><div ogSliderThumb #thumb="ogSliderThumb"></div></div></div>`,
    expected: {
      code: -998003,
      span: "ogSliderThumb",
      message: /No directive found with exportAs 'ogSliderThumb'/,
    },
  },
  {
    name: "slider-multiple-positive",
    family: "slider",
    template: `<div ogSliderMultiple #range="ogSliderMultiple" [(value)]="prices" (valueChange)="numbersOutput($event)" (valueCommit)="numbersOutput($event)" minValue="0" maxValue="500" step="5" minStepsBetweenThumbs="2" orientation="vertical" disabled (touch)="touched()"><div ogSliderTrack><div ogSliderThumb aria-label="Low" (click)="numbersOutput(range.state.value()); numbersOutput(range.state.percents()); observeBoolean(range.state.dragging()); observeOrientation(range.state.orientation()); observeMultipleState(range.state); observeMultipleCommits(range.state.valueCommit); range.focus({ preventScroll: true })"></div></div></div><div ogField><span ogFieldLabel>Price</span><div ogSliderMultiple [formField]="rangeForm.mutable" minValue="0" maxValue="500" step="5" (touch)="touched()"><div ogSliderTrack><div ogSliderThumb></div><div ogSliderThumb></div></div></div></div><div ogSliderMultiple [formField]="rangeForm.frozen" [minValue]="10" [maxValue]="20" [minStepsBetweenThumbs]="1" [orientation]="'horizontal'"></div>`,
  },
  {
    name: "slider-multiple-scalar-field",
    family: "slider",
    template: `<div ogSliderMultiple [formField]="rangeForm.scalar"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /Type 'number' is not assignable to type 'readonly number\[\]'/,
    },
  },
  {
    name: "slider-multiple-string-field",
    family: "slider",
    template: `<div ogSliderMultiple [formField]="rangeForm.labels"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /Type 'string\[\]' is not assignable to type 'readonly number\[\]'/,
    },
  },
  {
    name: "slider-multiple-model",
    family: "slider",
    template: `<div ogSliderMultiple [(value)]="volume"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /Type 'number' is not assignable to type 'readonly number\[\]'/,
    },
  },
  {
    name: "slider-multiple-commit-output",
    family: "slider",
    template: `<div ogSliderMultiple (valueCommit)="mutableOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /'readonly number\[\]' is not assignable to parameter of type 'number\[\]'/,
    },
  },
  {
    name: "slider-multiple-orientation",
    family: "slider",
    template: `<div ogSliderMultiple [orientation]="'diagonal'"></div>`,
    expected: {
      code: 2322,
      span: "orientation",
      message: /Type '"diagonal"' is not assignable to type 'OrigamiSliderOrientation'/,
    },
  },
  {
    name: "number-field-positive",
    family: "number-field",
    template: `<div ogField><label ogFieldLabel>Amount</label><div ogNumberField #amount="ogNumberField" [formField]="form.amount" minimumFractionDigits="2" maximumFractionDigits="2" (touch)="touched()" (click)="amount.focus({ preventScroll: true }); countOutput(amount.state.value()); observeState(amount.state)"><button ogNumberFieldDecrement aria-label="Decrease">−</button><input ogNumberFieldInput /><button ogNumberFieldIncrement aria-label="Increase">+</button></div></div><div ogNumberField [(value)]="count" (valueChange)="countOutput($event)" min="0" max="20" step="5" maximumFractionDigits="0" useGrouping="false" locale="en-US" disabled readonly><input ogNumberFieldInput aria-label="Tickets" /></div>`,
  },
  {
    name: "number-field-form-string",
    family: "number-field",
    template: `<div ogNumberField [formField]="form.label"><input ogNumberFieldInput /></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /string \| null.*number \| null/s,
    },
  },
  {
    name: "number-field-output",
    family: "number-field",
    template: `<div ogNumberField [(value)]="count" (valueChange)="labelOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /number \| null.*not assignable to parameter of type 'string \| null'/s,
    },
  },
  {
    name: "number-field-static-min",
    family: "number-field",
    template: `<div ogNumberField [formField]="form.amount" min="0"></div>`,
    expected: {
      code: -998022,
      span: 'min="0"',
      message:
        /Setting the 'min' attribute is not allowed on nodes using the '\[formField\]' directive/,
    },
  },
  {
    name: "otp-field-positive",
    family: "otp-field",
    template: `<div ogField><label ogFieldLabel>Code</label><div ogOtpField #otp="ogOtpField" [formField]="form.code" (touch)="touched()" (valueChange)="codeOutput($event)" (click)="otp.focus({ preventScroll: true }); codeOutput(otp.state.value()); observeState(otp.state)"><input ogOtpFieldInput autocomplete="new-password" />@for (cell of otp.state.cells(); track cell.index) {<span (click)="observeCell(cell)">{{ cell.char }}</span>}</div></div><div ogOtpField [(value)]="code" (valueChange)="codeOutput($event)" length="4" mask disabled readonly><input ogOtpFieldInput aria-label="PIN" [attr.autocomplete]="'current-password'" /></div>`,
  },
  {
    name: "otp-field-form-number",
    family: "otp-field",
    template: `<div ogOtpField [formField]="form.amount"><input ogOtpFieldInput /></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /number \| null.*string/s,
    },
  },
  {
    name: "otp-field-output",
    family: "otp-field",
    template: `<div ogOtpField [(value)]="code" (valueChange)="countOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /string.*not assignable to parameter of type 'number'/s,
    },
  },
  {
    name: "otp-field-input-state",
    family: "otp-field",
    template: `<div ogOtpField><input ogOtpFieldInput #input="ogOtpFieldInput" /></div>`,
    expected: {
      code: -998003,
      span: "ogOtpFieldInput",
      message: /No directive found with exportAs 'ogOtpFieldInput'/,
    },
  },
  {
    name: "file-field-positive",
    family: "file-field",
    template: `<div ogField><div ogFileField #picker="ogFileField" [formField]="form.file" (touch)="touched()" (click)="picker.focus({ preventScroll: true }); fileOutput(picker.state.value()); observeState(picker.state)"><label ogFieldLabel ogFileFieldDropZone>Attachment <input ogFileFieldInput /></label>@if (picker.state.value()) { <button ogFileFieldClear aria-label="Remove the attachment">×</button> }</div></div><div ogFileField ogFileFieldDropZone [(value)]="attachment" (valueChange)="fileOutput($event)" disabled><input ogFileFieldInput aria-label="Attachment" /></div>`,
  },
  {
    name: "file-field-form-string",
    family: "file-field",
    template: `<div ogFileField [formField]="form.label"><input ogFileFieldInput /></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /string \| null.*File \| null/s,
    },
  },
  {
    name: "file-field-form-array",
    family: "file-field",
    template: `<div ogFileField [formField]="form.files"><input ogFileFieldInput /></div>`,
    expected: {
      code: 2740,
      span: "formField",
      message: /Type 'File\[\]' is missing the following properties from type 'File'/,
    },
  },
  {
    name: "file-field-output",
    family: "file-field",
    template: `<div ogFileField [(value)]="attachment" (valueChange)="labelOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /File \| null.*not assignable to parameter of type 'string \| null'/s,
    },
  },
  {
    name: "progress-positive",
    family: "progress",
    template: `<div ogProgress #p="ogProgress" [value]="step()" [max]="steps()" [valueText]="label()" aria-label="Steps" (click)="numberOutput(p.state.value()); numberOutput(p.state.percent()); booleanOutput(p.state.complete()); textOutput(p.state.valueText()); observeState(p.state)"></div><div ogProgress value="2" max="4" valueText="Βήμα 2 από 4" aria-label="Attributes"></div><div ogProgress [value]="null" aria-label="Loading"></div>`,
  },
  {
    name: "progress-value-text-number",
    family: "progress",
    template: `<div ogProgress [valueText]="count()"></div>`,
    expected: {
      code: 2322,
      span: "valueText",
      message: /number.*not assignable to type 'string'/s,
    },
  },
  {
    name: "progress-state-value",
    family: "progress",
    template: `<div ogProgress #p="ogProgress" (click)="textOutput(p.state.value())"></div>`,
    expected: {
      code: 2345,
      span: "value",
      message: /number \| null.*not assignable to parameter of type 'string \| null'/s,
    },
  },
  {
    name: "query-field-positive",
    family: "query-field",
    template: `<div ogQueryField #qf="ogQueryField" [(query)]="query" [analysis]="analysis()" (caretChange)="caretOutput($event)" (search)="searchOutput($event)"><input ogQueryFieldInput aria-label="Search" /><div ogQueryFieldContent [gap]="4">@if (qf.state.caretToken()?.error; as error) {<p ogQueryFieldMessage id="query-message">{{ error }}</p>}@for (s of qf.state.suggestions(); track $index) {<div ogQueryFieldSuggestion [suggestion]="s" [id]="'query-row-' + $index" (click)="labelOutput(s.label)">{{ s.label }}</div>}</div><div ogQueryFieldErrors id="query-errors" hidden></div></div>`,
  },
  {
    name: "query-field-part-id-typed",
    family: "query-field",
    template: `<div ogQueryField><div ogQueryFieldErrors [id]="1"></div></div>`,
    expected: {
      code: 2322,
      span: "id",
      message: /number.*not assignable to type 'string'/s,
    },
  },
  {
    name: "query-field-suggestion-missing",
    family: "query-field",
    template: `<div ogQueryField><div ogQueryFieldContent><div ogQueryFieldSuggestion></div></div></div>`,
    expected: {
      code: -998008,
      span: "div",
      message:
        /Required input 'suggestion' from directive OrigamiQueryFieldSuggestion must be specified/,
    },
  },
  {
    name: "query-field-suggestion-label-typed",
    family: "query-field",
    template: `<div ogQueryField #qf="ogQueryField" [analysis]="analysis()">@for (s of qf.state.suggestions(); track $index) {<span (click)="caretOutput(s.label)"></span>}</div>`,
    expected: {
      code: 2345,
      span: "label",
      message: /string.*not assignable to parameter of type 'number'/s,
    },
  },
  {
    name: "query-field-caret-output",
    family: "query-field",
    template: `<div ogQueryField (caretChange)="labelOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /number \| null.*not assignable to parameter of type 'string'/s,
    },
  },
  {
    name: "stepper-positive",
    family: "stepper",
    template: `<div ogStepper #s="ogStepper" linear [(value)]="step" [disabled]="false" (valueChange)="textOutput($event)"><ol aria-label="Progress"><li><button ogStepperTrigger value="shipping" id="shipping-trigger" focusableWhenDisabled>Shipping</button></li></ol><section ogStepperStep value="shipping" #shipping="ogStepperStep" [field]="checkout.shipping" [disabled]="false">@if (shipping.state.current()) {<input [formField]="checkout.shipping.name" /><button ogStepperNext (click)="textOutput(s.state.value()); numberOutput(s.state.index()); observeState(s.state)">Continue</button>}</section><section ogStepperStep value="notes" [field]="checkout"><button ogStepperPrevious>Back</button></section></div>`,
  },
  {
    name: "stepper-step-value-missing",
    family: "stepper",
    template: `<div ogStepper><section ogStepperStep></section></div>`,
    expected: {
      code: -998008,
      span: "section",
      message: /Required input 'value' from directive OrigamiStepperStep must be specified/,
    },
  },
  {
    name: "stepper-trigger-value-missing",
    family: "stepper",
    template: `<div ogStepper><button ogStepperTrigger>Shipping</button></div>`,
    expected: {
      code: -998008,
      span: "button",
      message: /Required input 'value' from directive OrigamiStepperTrigger must be specified/,
    },
  },
  {
    name: "stepper-step-field-not-a-tree",
    family: "stepper",
    template: `<div ogStepper><section ogStepperStep value="shipping" [field]="plain()"></section></div>`,
    expected: {
      code: 2322,
      span: "field",
      message: /not assignable to type 'FieldTree<unknown>/s,
    },
  },
  {
    name: "stepper-state-value-typed",
    family: "stepper",
    template: `<div ogStepper #s="ogStepper" (click)="numberOutput(s.state.value())"></div>`,
    expected: {
      code: 2345,
      span: "value",
      message: /string \| null.*not assignable to parameter of type 'number'/s,
    },
  },
  {
    name: "fieldset-positive",
    family: "fieldset",
    template: `<form><fieldset ogFieldset #address="ogFieldset" [field]="checkout.address" aria-labelledby="external"><div ogFieldsetLegend id="billing-legend">Billing</div><p ogFieldsetDescription [id]="'billing-hint'">Hint</p><input [formField]="checkout.address.street" />@if (address.state.errorsShown()) {<p ogFieldsetError>{{ address.state.errors()[0]?.message }}</p>}<button type="button" (click)="booleanOutput(address.state.disabled()); booleanOutput(address.state.touched()); observeState(address.state)">Check</button></fieldset><fieldset ogFieldset [field]="checkout"></fieldset><fieldset ogFieldset></fieldset></form>`,
  },
  {
    name: "fieldset-root-on-div",
    family: "fieldset",
    template: `<div ogFieldset #group="ogFieldset"></div>`,
    expected: {
      code: -998003,
      span: "ogFieldset",
      message: /No directive found with exportAs 'ogFieldset'/,
    },
  },
  {
    name: "fieldset-field-not-a-tree",
    family: "fieldset",
    template: `<fieldset ogFieldset [field]="plain()"></fieldset>`,
    expected: {
      code: 2322,
      span: "field",
      message: /not assignable to type 'FieldTree<unknown>/s,
    },
  },
  {
    name: "fieldset-state-typed",
    family: "fieldset",
    template: `<fieldset ogFieldset #group="ogFieldset" (click)="numberOutput(group.state.errorsShown())"></fieldset>`,
    expected: {
      code: 2345,
      span: "errorsShown",
      message: /boolean.*not assignable to parameter of type 'number'/s,
    },
  },
  {
    name: "tree-positive",
    family: "tree",
    template: `<div ogField><span ogFieldLabel>Folder</span><ul ogTreeSingle #tree="ogTreeSingle" [formField]="form.folder" [(expanded)]="open" (touch)="touched()" (click)="tree.focus({ preventScroll: true }); observeState(tree.state)"><li ogTreeItem #item="ogTreeItem" value="docs" [disabled]="false" focusableWhenDisabled label="Docs" hiding="until-found" (click)="observeItem(item.state)"><button ogTreeItemToggle aria-label="Toggle Docs"></button>Docs<ul ogTreeGroup #group="ogTreeGroup" (click)="observeGroup(group.state)"><li ogTreeItem value="docs/readme">README</li></ul></li></ul></div><ul ogTreeSingle [(value)]="selected" disabled (valueChange)="valueOutput($event)"></ul><ul ogTreeMultiple [formField]="form.folders"></ul><ul ogTreeMultiple [(value)]="picks" (valueChange)="picksOutput($event)"></ul>`,
  },
  {
    name: "tree-item-value-missing",
    family: "tree",
    template: `<ul ogTreeSingle><li ogTreeItem>Docs</li></ul>`,
    expected: {
      code: -998008,
      span: "li",
      message: /Required input 'value' from directive OrigamiTreeItem must be specified/,
    },
  },
  {
    name: "tree-item-value-undefined",
    family: "tree",
    template: `<ul ogTreeSingle><li ogTreeItem [value]="maybe()">Docs</li></ul>`,
    expected: {
      code: 2322,
      span: "value",
      message: /undefined.*not assignable to type 'string'/s,
    },
  },
  {
    name: "tree-single-form-model-number",
    family: "tree",
    template: `<ul ogTreeSingle [formField]="form.count"></ul>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /number.*not assignable to type 'string'/s,
    },
  },
  {
    name: "tree-multiple-form-model-string",
    family: "tree",
    template: `<ul ogTreeMultiple [formField]="form.name"></ul>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /Type 'string' is not assignable to type 'readonly string\[\]'/,
    },
  },
  {
    name: "tree-multiple-output",
    family: "tree",
    template: `<ul ogTreeMultiple (valueChange)="wrongOutput($event)"></ul>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /'readonly string\[\]' is not assignable to parameter of type 'string\[\]'/,
    },
  },
  {
    name: "tree-toggle-no-button-inputs",
    family: "tree",
    template: `<ul ogTreeSingle><li ogTreeItem value="docs"><button ogTreeItemToggle [focusableWhenDisabled]="true"></button></li></ul>`,
    expected: {
      code: -998002,
      span: '[focusableWhenDisabled]="true"',
      message: /Can't bind to 'focusableWhenDisabled' since it isn't a known property of 'button'/,
    },
  },
  {
    name: "color-positive",
    family: "color",
    template: `<div ogField><span ogFieldLabel>Accent</span><div ogColorPicker #picker="ogColorPicker" [formField]="form.accent" (touch)="touched()" (valueCommit)="committed($event)" (click)="picker.focus({ preventScroll: true }); observePicker(picker.state)"><div ogColorSlider #hue="ogColorSlider" [channel]="channel()" space="hsb" orientation="vertical" [valueText]="text" disabled (click)="observeSlider(hue.state); hue.focus()"><div ogColorSliderTrack><div ogColorSliderThumb></div></div></div></div></div><div ogColorPicker [(value)]="accent" disabled></div><div ogColorSlider channel="alpha" [formField]="form.accent" (valueCommit)="committed($event)"></div><div ogField><span ogFieldLabel>Shade</span><div ogColorArea #area="ogColorArea" [formField]="form.accent" space="hsl" [valueText]="text" (touch)="touched()" (valueCommit)="committed($event)" (click)="area.focus({ preventScroll: true }); observeArea(area.state)"><div ogColorAreaThumb><span ogColorAreaSlider axis="x" aria-label="Saturation"></span><span ogColorAreaSlider axis="y" aria-label="Lightness"></span></div></div></div><div ogColorArea [(value)]="accent" disabled></div>`,
  },
  {
    name: "color-s3-positive",
    family: "color",
    template: `<div ogField><label ogFieldLabel>Accent</label><div ogColorField #field="ogColorField" format="hsl" [formField]="form.accent" (touch)="touched()" (valueCommit)="committed($event)" (click)="field.focus({ preventScroll: true }); observeField(field.state)"><input ogColorFieldInput id="accent-input" /></div></div><div ogColorPicker [(value)]="accent"><div ogColorField disabled><input ogColorFieldInput /></div><div ogColorSwatchGroup aria-label="Presets"><button ogColorSwatchItem color="#e11d48" aria-label="Rose"></button></div></div><div ogColorSwatchGroup #group="ogColorSwatchGroup" [formField]="form.accent" (touch)="touched()" (valueCommit)="committed($event)" (click)="group.focus(); observeSwatches(group.state)"><button ogColorSwatchItem [color]="brand" disabled aria-label="Brand"></button></div><span ogColorSwatch [color]="accent()"></span><span ogColorSwatch color="#e11d48"></span>`,
  },
  {
    name: "color-swatch-item-color-missing",
    family: "color",
    template: `<div ogColorSwatchGroup><button ogColorSwatchItem></button></div>`,
    expected: {
      code: -998008,
      span: "button",
      message: /Required input 'color' from directive OrigamiColorSwatchItem must be specified/,
    },
  },
  {
    name: "color-swatch-item-color-number",
    family: "color",
    template: `<div ogColorSwatchGroup><button ogColorSwatchItem [color]="1"></button></div>`,
    expected: {
      code: 2322,
      span: "color",
      message:
        /number.*not assignable to type '(?:string \| OrigamiColor|OrigamiColor \| string)'/s,
    },
  },
  {
    name: "color-field-format-unknown",
    family: "color",
    template: `<div ogColorField format="cmyk"><input ogColorFieldInput /></div>`,
    expected: {
      code: 2322,
      span: "format",
      message: /"cmyk".*not assignable to type 'OrigamiColorFormat'/s,
    },
  },
  {
    name: "color-field-form-model-string",
    family: "color",
    template: `<div ogColorField [formField]="form.name"><input ogColorFieldInput /></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /string.*not assignable to type 'OrigamiColor'/s,
    },
  },
  {
    name: "color-area-slider-axis-missing",
    family: "color",
    template: `<div ogColorArea><span ogColorAreaSlider></span></div>`,
    expected: {
      code: -998008,
      span: "span",
      message: /Required input 'axis' from directive OrigamiColorAreaSlider must be specified/,
    },
  },
  {
    name: "color-area-slider-axis-unknown",
    family: "color",
    template: `<div ogColorArea><span ogColorAreaSlider axis="z"></span></div>`,
    expected: {
      code: 2322,
      span: "axis",
      message: /"z".*not assignable to type '("x" \| "y"|"y" \| "x")'/s,
    },
  },
  {
    name: "color-area-space-rgb",
    family: "color",
    template: `<div ogColorArea space="rgb"></div>`,
    expected: {
      code: 2322,
      span: "space",
      message: /"rgb".*not assignable to type '("hsb" \| "hsl"|"hsl" \| "hsb")'/s,
    },
  },
  {
    name: "color-area-composer-positive",
    family: "color-area-composer",
    template: `<span appBrightness axis="x" aria-label="Brightness"></span>`,
  },
  {
    name: "color-area-composer-unexposed-axis",
    family: "color-area-composer-unexposed",
    template: `<span appAxis></span>`,
    expected: {
      code: -992019,
      span: "OrigamiColorAreaSlider",
      message: /Required input 'axis' from host directive OrigamiColorAreaSlider must be exposed/,
      inImports: true,
    },
  },
  {
    name: "color-slider-channel-missing",
    family: "color",
    template: `<div ogColorSlider></div>`,
    expected: {
      code: -998008,
      span: "div",
      message: /Required input 'channel' from directive OrigamiColorSlider must be specified/,
    },
  },
  {
    name: "color-slider-channel-unknown",
    family: "color",
    template: `<div ogColorSlider channel="chroma"></div>`,
    expected: {
      code: 2322,
      span: "channel",
      message: /"chroma".*not assignable to type 'OrigamiColorChannel'/s,
    },
  },
  {
    name: "color-picker-form-model-string",
    family: "color",
    template: `<div ogColorPicker [formField]="form.name"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /string.*not assignable to type 'OrigamiColor'/s,
    },
  },
  {
    name: "color-picker-output",
    family: "color",
    template: `<div ogColorPicker (valueCommit)="wrongOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /'OrigamiColor \| null' is not assignable to parameter of type 'OrigamiColor'/,
    },
  },
  {
    name: "checkbox-group-positive",
    family: "checkbox-group",
    template: `<div ogField><span ogFieldLabel>Toppings</span><div ogCheckboxGroup #group="ogCheckboxGroup" [formField]="form.toppings" (touch)="touched()" (click)="group.focus({ preventScroll: true }); observeState(group.state)"><button ogCheckboxGroupParent #all="ogCheckboxGroupParent" disabled focusableWhenDisabled id="all" (click)="observeCheckbox(all.state)"></button><button ogCheckboxGroupItem #olive="ogCheckboxGroupItem" value="olive" [disabled]="false" focusableWhenDisabled [id]="'olive'" (click)="observeCheckbox(olive.state)"></button><button ogCheckboxGroupItem [value]="text()"></button></div></div><div ogCheckboxGroup [(value)]="picks" disabled (valueChange)="picksOutput($event)"></div><div ogCheckboxGroup [formField]="form.frozen"></div>`,
  },
  {
    name: "checkbox-group-item-value-missing",
    family: "checkbox-group",
    template: `<div ogCheckboxGroup><button ogCheckboxGroupItem>Olive</button></div>`,
    expected: {
      code: -998008,
      span: "button",
      message: /Required input 'value' from directive OrigamiCheckboxGroupItem must be specified/,
    },
  },
  {
    name: "checkbox-group-item-value-undefined",
    family: "checkbox-group",
    template: `<div ogCheckboxGroup><button ogCheckboxGroupItem [value]="maybe()">Olive</button></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /undefined.*not assignable to type 'string'/s,
    },
  },
  {
    name: "checkbox-group-form-model-string",
    family: "checkbox-group",
    template: `<div ogCheckboxGroup [formField]="form.name"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /Type 'string' is not assignable to type 'readonly string\[\]'/,
    },
  },
  {
    name: "checkbox-group-form-model-numbers",
    family: "checkbox-group",
    template: `<div ogCheckboxGroup [formField]="form.counts"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /number.*not assignable to type 'string'/s,
    },
  },
  {
    name: "checkbox-group-string-model",
    family: "checkbox-group",
    template: `<div ogCheckboxGroup [(value)]="text"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /Type 'string' is not assignable to type 'readonly string\[\]'/,
    },
  },
  {
    name: "checkbox-group-output",
    family: "checkbox-group",
    template: `<div ogCheckboxGroup (valueChange)="wrongOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /'readonly string\[\]' is not assignable to parameter of type 'string\[\]'/,
    },
  },
  {
    name: "checkbox-group-parent-no-checked",
    family: "checkbox-group",
    template: `<div ogCheckboxGroup><button ogCheckboxGroupParent [checked]="true"></button></div>`,
    expected: {
      code: -998002,
      span: `[checked]="true"`,
      message: /Can't bind to 'checked' since it isn't a known property of 'button'/,
    },
  },
  {
    name: "checkbox-group-own-model-positive",
    family: "checkbox-group-own-model",
    template: `<app-toppings #toppings [formField]="form.toppings" (touch)="touched()" (click)="toppings.focus()"><button ogCheckboxGroupItem value="olive"></button></app-toppings>`,
  },
  {
    name: "checkbox-group-own-model-string",
    family: "checkbox-group-own-model",
    template: `<app-toppings [formField]="form.name"></app-toppings>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /Type 'string' is not assignable to type 'readonly string\[\]'/,
    },
  },
  {
    name: "meter-positive",
    family: "meter",
    template: `<div ogMeter #m="ogMeter" [value]="percentage()" [min]="lower()" [max]="upper()" [valueText]="label()" aria-label="Arrivals" (click)="numberOutput(m.state.value()); numberOutput(m.state.percent()); textOutput(m.state.valueText()); observeState(m.state)"></div><div ogMeter value="15" min="10" max="20" valueText="15 από 20" aria-label="Attributes"></div>`,
  },
  {
    name: "meter-value-missing",
    family: "meter",
    template: `<div ogMeter aria-label="Arrivals"></div>`,
    expected: {
      code: -998008,
      span: "div",
      message: /Required input 'value' from directive OrigamiMeter must be specified/,
    },
  },
  {
    name: "meter-value-undefined",
    family: "meter",
    template: `<div ogMeter [value]="maybe()"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /undefined.*not assignable to type 'string \| number'/s,
    },
  },
  {
    name: "meter-value-null",
    family: "meter",
    template: `<div ogMeter [value]="null"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /null.*not assignable to type 'string \| number'/s,
    },
  },
  {
    name: "meter-state-value-text",
    family: "meter",
    template: `<div ogMeter #m="ogMeter" [value]="percentage()" (click)="numberOutput(m.state.valueText())"></div>`,
    expected: {
      code: 2345,
      span: "valueText",
      message: /string.*not assignable to parameter of type 'number'/s,
    },
  },
  {
    name: "meter-composer-unexposed-value",
    family: "meter-composer",
    template: `<div appGauge></div>`,
    expected: {
      code: -992019,
      span: "OrigamiMeter",
      message: /Required input 'value' from host directive OrigamiMeter must be exposed/,
      inImports: true,
    },
  },
  {
    name: "pagination-positive",
    family: "pagination",
    template: `<nav ogPagination #p="ogPagination" [(page)]="page" [total]="total()" pageSize="10" [siblings]="2" boundaries="0" aria-label="Pages" (pageChange)="numberOutput($event)"><button ogPaginationFirst>First</button><button ogPaginationPrevious>Previous</button>@for (item of p.state.range(); track item.key) { @if (item.type === "page") { <button ogPaginationItem [page]="item.page">{{ item.page }}</button><a ogPaginationLink [page]="item.page" href="?page={{ item.page }}">{{ item.page }}</a> } @else { <span aria-hidden="true">…</span> } }<button ogPaginationNext>Next</button><button ogPaginationLast>Last</button><span (click)="numberOutput(p.state.page()); numberOutput(p.state.from()); observeState(p.state)"></span></nav><div ogPagination total="5" pageSize="2"><button ogPaginationItem page="1">1</button></div>`,
  },
  {
    name: "pagination-total-missing",
    family: "pagination",
    template: `<nav ogPagination pageSize="10"></nav>`,
    expected: {
      code: -998008,
      span: "nav",
      message: /Required input 'total' from directive OrigamiPagination must be specified/,
    },
  },
  {
    name: "pagination-page-size-missing",
    family: "pagination",
    template: `<nav ogPagination [total]="total()"></nav>`,
    expected: {
      code: -998008,
      span: "nav",
      message: /Required input 'pageSize' from directive OrigamiPagination must be specified/,
    },
  },
  {
    name: "pagination-total-null",
    family: "pagination",
    template: `<nav ogPagination [total]="null" pageSize="10"></nav>`,
    expected: {
      code: 2322,
      span: "total",
      message: /null.*not assignable to type 'string \| number'/s,
    },
  },
  {
    name: "pagination-total-undefined",
    family: "pagination",
    template: `<nav ogPagination [total]="maybe()" pageSize="10"></nav>`,
    expected: {
      code: 2322,
      span: "total",
      message: /undefined.*not assignable to type 'string \| number'/s,
    },
  },
  {
    name: "pagination-page-string-model",
    family: "pagination",
    template: `<nav ogPagination [(page)]="text" [total]="total()" pageSize="10"></nav>`,
    expected: {
      code: 2322,
      span: "page",
      message: /Type 'string' is not assignable to type 'number'/,
    },
  },
  {
    name: "pagination-item-page-missing",
    family: "pagination",
    template: `<nav ogPagination [total]="total()" pageSize="10"><button ogPaginationItem>1</button></nav>`,
    expected: {
      code: -998008,
      span: "button",
      message: /Required input 'page' from directive OrigamiPaginationItem must be specified/,
    },
  },
  {
    name: "pagination-item-page-null",
    family: "pagination",
    template: `<nav ogPagination [total]="total()" pageSize="10"><button ogPaginationItem [page]="null">1</button></nav>`,
    expected: {
      code: 2322,
      span: "page",
      message: /null.*not assignable to type 'string \| number'/s,
    },
  },
  {
    name: "pagination-link-page-undefined",
    family: "pagination",
    template: `<nav ogPagination [total]="total()" pageSize="10"><a ogPaginationLink [page]="maybe()">1</a></nav>`,
    expected: {
      code: 2322,
      span: "page",
      message: /undefined.*not assignable to type 'string \| number'/s,
    },
  },
  {
    name: "pagination-composer-unexposed-total",
    family: "pagination-composer",
    template: `<nav appPager pageSize="10"></nav>`,
    expected: {
      code: -992019,
      span: "OrigamiPagination",
      message: /Required input 'total' from host directive OrigamiPagination must be exposed/,
      inImports: true,
    },
  },
  {
    name: "pagination-item-composer-unexposed-page",
    family: "pagination-item-composer",
    template: `<nav ogPagination total="5" pageSize="1"><button appPageButton></button></nav>`,
    expected: {
      code: -992019,
      span: "OrigamiPaginationItem",
      message: /Required input 'page' from host directive OrigamiPaginationItem must be exposed/,
      inImports: true,
    },
  },
  {
    name: "toc-positive",
    family: "toc",
    template: `<nav ogToc #toc="ogToc" aria-label="On this page"><a ogTocLink="install" href="#install">Install</a><a [ogTocLink]="heading()" [href]="'#' + heading()">Dynamic</a><span (click)="textOutput(toc.state.current()); observeState(toc.state)"></span></nav>`,
  },
  {
    name: "toc-link-exposed-positive",
    family: "toc-link-exposed",
    template: `<nav ogToc><a appTocEntry ogTocLink="install" href="#install">Install</a></nav>`,
  },
  {
    name: "toc-link-missing",
    family: "toc-link-exposed",
    template: `<nav ogToc><a appTocEntry href="#install">Install</a></nav>`,
    expected: {
      code: -998008,
      span: "a",
      message: /Required input 'ogTocLink' from directive OrigamiTocLink must be specified/,
    },
  },
  {
    name: "toc-link-null",
    family: "toc",
    template: `<nav ogToc><a [ogTocLink]="null">Install</a></nav>`,
    expected: {
      code: 2322,
      span: "ogTocLink",
      message: /null.*not assignable to type 'string'/s,
    },
  },
  {
    name: "toc-link-undefined",
    family: "toc",
    template: `<nav ogToc><a [ogTocLink]="maybe()">Install</a></nav>`,
    expected: {
      code: 2322,
      span: "ogTocLink",
      message: /undefined.*not assignable to type 'string'/s,
    },
  },
  {
    name: "toc-link-number",
    family: "toc",
    template: `<nav ogToc><a [ogTocLink]="count()">Install</a></nav>`,
    expected: {
      code: 2322,
      span: "ogTocLink",
      message: /number.*not assignable to type 'string'/s,
    },
  },
  {
    name: "toc-link-composer-unexposed",
    family: "toc-link-composer",
    template: `<nav ogToc><a appTocEntry href="#install">Install</a></nav>`,
    expected: {
      code: -992019,
      span: "OrigamiTocLink",
      message: /Required input 'ogTocLink' from host directive OrigamiTocLink must be exposed/,
      inImports: true,
    },
  },
  {
    name: "sort-positive",
    family: "sort",
    template: `<table ogSort #t="ogSort" [(sort)]="sort" start="descending" clearable [disabled]="busy()" (sortChange)="sortOutput($event)"><thead><tr><th ogSortHeader column="name" #h="ogSortHeader" scope="col"><button ogSortButton (click)="sortOutput(h.state.next()); sortOutput(t.state.sort()); observeState(t.state); observeHeader(h.state)">Name</button></th><th ogSortHeader [column]="key()" #s="ogSortHeader"><a href="?sort={{ s.state.next()?.column }}">Submitted</a></th></tr></thead></table><table ogSort [sort]="null" start="ascending" disabled></table>`,
  },
  {
    name: "sort-column-missing",
    family: "sort",
    template: `<table ogSort><thead><tr><th ogSortHeader>Name</th></tr></thead></table>`,
    expected: {
      code: -998008,
      span: "th",
      message: /Required input 'column' from directive OrigamiSortHeader must be specified/,
    },
  },
  {
    name: "sort-column-undefined",
    family: "sort",
    template: `<table ogSort><thead><tr><th ogSortHeader [column]="maybe()">Name</th></tr></thead></table>`,
    expected: {
      code: 2322,
      span: "column",
      message: /undefined.*not assignable to type 'string'/s,
    },
  },
  {
    name: "sort-start-asc",
    family: "sort",
    template: `<table ogSort [start]="'asc'"></table>`,
    expected: {
      code: 2322,
      span: "start",
      message: /'"asc"' is not assignable to type 'OrigamiSortDirection'/,
    },
  },
  {
    name: "sort-string-model",
    family: "sort",
    template: `<table ogSort [(sort)]="text"></table>`,
    expected: {
      code: 2322,
      span: "sort",
      message: /Type 'string' is not assignable to type 'OrigamiSortDescriptor/,
    },
  },
  {
    name: "sort-header-composer-unexposed-column",
    family: "sort-header-composer",
    template: `<table ogSort><thead><tr><th appColumn>Name</th></tr></thead></table>`,
    expected: {
      code: -992019,
      span: "OrigamiSortHeader",
      message: /Required input 'column' from host directive OrigamiSortHeader must be exposed/,
      inImports: true,
    },
  },
  {
    name: "sort-header-aliased-composer-unbound-column",
    family: "sort-header-aliased-composer",
    template: `<table ogSort><thead><tr><th appSortColumn>Name</th></tr></thead></table>`,
    expected: {
      code: -998008,
      span: "th",
      message: /Required input 'sortColumn' from directive OrigamiSortHeader must be specified/,
    },
  },
  {
    name: "password-field-positive",
    family: "password-field",
    template: `<div ogPasswordField #pw="ogPasswordField" [(visible)]="shown" [disabled]="busy()" (visibleChange)="visibleOutput($event)"><input ogPasswordFieldInput autocomplete="current-password" /><button ogPasswordFieldToggle aria-label="Show password" (click)="visibleOutput(pw.state.visible()); observeState(pw.state)"></button></div><div ogPasswordField [visible]="true" disabled></div>`,
  },
  {
    name: "autocomplete-positive",
    family: "autocomplete",
    template: `<div ogField><label ogFieldLabel>City</label><div ogAutocomplete #ac="ogAutocomplete" [formField]="form.city" autoHighlight (submitted)="textOutput($event)" (touch)="touched()"><input ogAutocompleteInput [id]="'city'" />@if (ac.state.open()) {<div ogAutocompleteContent side="block-start" align="end" [gap]="4" [id]="'cities'"><div ogAutocompleteItem #item="ogAutocompleteItem" value="Paris" [disabled]="false" [id]="'paris'" (chosen)="chosen()" (click)="observeState(ac.state, item.state)">Paris</div><div ogAutocompleteItem [value]="maybe()">Any</div></div>}</div></div><div ogAutocomplete [(value)]="text" disabled [autoHighlight]="true" (valueChange)="textOutput($event)"><input ogAutocompleteInput /><div ogAutocompleteList [id]="'rows'"><div ogAutocompleteItem disabled>Run</div></div></div>`,
  },
  {
    name: "autocomplete-number-value",
    family: "autocomplete",
    template: `<div ogAutocomplete [value]="count()"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /Type 'number' is not assignable to type 'string'/,
    },
  },
  {
    name: "autocomplete-form-model-number",
    family: "autocomplete",
    template: `<div ogAutocomplete [formField]="form.count"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /number.*not assignable to type 'string'/s,
    },
  },
  {
    name: "autocomplete-item-number-value",
    family: "autocomplete",
    template: `<div ogAutocomplete><div ogAutocompleteList><div ogAutocompleteItem [value]="count()"></div></div></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /Type 'number' is not assignable to type 'string'/,
    },
  },
  {
    name: "autocomplete-composer-positive",
    family: "autocomplete-composer",
    template: `<div appCitySearch [formField]="form.city"></div>`,
  },
  {
    name: "autocomplete-composer-form-model-number",
    family: "autocomplete-composer",
    template: `<div appCitySearch [formField]="form.count"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /number.*not assignable to type 'string'/s,
    },
  },
  {
    name: "hover-card-positive",
    family: "hover-card",
    template: `<span ogHoverCard #card="ogHoverCard" [(open)]="shown" disabled [openDelay]="400" [closeDelay]="0" (openChange)="openOutput($event)"><a ogHoverCardTrigger href="/people/ada" id="ada">@ada</a><span ogHoverCardContent #content="ogHoverCardContent" role="dialog" aria-labelledby="ada" side="inline-end" align="start" [gap]="8" (click)="observeState(card.state, content.state)"></span></span>`,
  },
  {
    name: "hover-card-string-delay",
    family: "hover-card",
    template: `<span ogHoverCard [openDelay]="text()"></span>`,
    expected: {
      code: 2322,
      span: "openDelay",
      message: /Type 'string' is not assignable to type 'number'/,
    },
  },
  {
    name: "navigation-menu-positive",
    family: "navigation-menu",
    template: `<nav ogNavigationMenu #nav="ogNavigationMenu" aria-label="Main" [(value)]="open" [openDelay]="0" closeDelay="300" (valueChange)="valueOutput($event)"><ul><li ogNavigationMenuItem #item="ogNavigationMenuItem" value="products" disabled><button ogNavigationMenuTrigger id="products" focusableWhenDisabled>Products</button><div ogNavigationMenuPanel #panel="ogNavigationMenuPanel" id="products-panel"><a ogNavigationMenuLink href="/products/a" (click)="observeState(nav.state, item.state.expanded(), panel.state.open())">A</a></div></li><li><a ogNavigationMenuLink href="/about">About</a></li></ul></nav>`,
  },
  {
    name: "navigation-menu-boolean-value",
    family: "navigation-menu",
    template: `<nav ogNavigationMenu [value]="flag()"></nav>`,
    expected: {
      code: 2322,
      span: "value",
      message: /Type 'boolean' is not assignable to type 'string'/,
    },
  },
  {
    name: "carousel-positive",
    family: "carousel",
    template: `<section ogCarousel #c="ogCarousel" aria-label="Products" [(value)]="slide" loop rotationInterval="5000" roleDescription="Karussell" (valueChange)="valueOutput($event)"><button ogCarouselRotation (click)="observeState(c.state)">Stop</button><div ogCarouselViewport id="track"><div ogCarouselSlide value="a"></div><div ogCarouselSlide [value]="'b'"></div></div><button ogCarouselPrevious>Previous</button><button ogCarouselNext>Next</button><div ogCarouselPicker><button ogCarouselPickerItem value="a"></button></div></section><section ogCarousel [rotationInterval]="null" [loop]="false"></section>`,
  },
  {
    name: "carousel-boolean-value",
    family: "carousel",
    template: `<section ogCarousel [value]="flag()"></section>`,
    expected: {
      code: 2322,
      span: "value",
      message: /Type 'boolean' is not assignable to type 'string'/,
    },
  },
  {
    name: "carousel-slide-value-missing",
    family: "carousel",
    template: `<section ogCarousel><div ogCarouselViewport><div ogCarouselSlide></div></div></section>`,
    expected: {
      code: -998008,
      span: "div",
      message: /Required input 'value' from directive OrigamiCarouselSlide must be specified/,
    },
  },
  {
    name: "password-field-string-model",
    family: "password-field",
    template: `<div ogPasswordField [(visible)]="text"></div>`,
    expected: {
      code: 2322,
      span: "visible",
      message: /Type 'string' is not assignable to type 'boolean'/,
    },
  },
  {
    name: "rating-positive",
    family: "rating",
    template: `<div ogField><span ogFieldLabel>Stay</span><div ogRating #r="ogRating" [formField]="form.stars" clearable (touch)="touched()" (click)="r.focus({ preventScroll: true }); observePreview(r.state.preview()); observeState(r.state)"><button ogRatingItem [value]="1"></button><button ogRatingItem value="2"></button><button ogRatingItem [value]="text()"></button><button ogRatingItem [value]="2.5"></button></div></div><div ogRating [(value)]="score" disabled [clearable]="true" (valueChange)="scoreOutput($event)"></div><div ogRating [formField]="form.whole"></div>`,
  },
  {
    name: "rating-item-value-missing",
    family: "rating",
    template: `<div ogRating><button ogRatingItem></button></div>`,
    expected: {
      code: -998008,
      span: "button",
      message: /Required input 'value' from directive OrigamiRatingItem must be specified/,
    },
  },
  {
    name: "rating-item-value-undefined",
    family: "rating",
    template: `<div ogRating><button ogRatingItem [value]="maybe()"></button></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /undefined.*not assignable to type 'string \| number'/s,
    },
  },
  {
    name: "rating-form-model-string",
    family: "rating",
    template: `<div ogRating [formField]="form.name"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /string.*not assignable to type 'number'/s,
    },
  },
  {
    name: "rating-string-model",
    family: "rating",
    template: `<div ogRating [(value)]="text"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /Type 'string' is not assignable to type 'number'/,
    },
  },
  {
    name: "rating-output",
    family: "rating",
    template: `<div ogRating (valueChange)="wrongOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /'number \| null' is not assignable to parameter of type 'number'/,
    },
  },
  {
    name: "rating-item-no-disabled",
    family: "rating",
    template: `<div ogRating><button ogRatingItem [value]="1" [focusableWhenDisabled]="true"></button></div>`,
    expected: {
      code: -998002,
      span: `[focusableWhenDisabled]="true"`,
      message: /Can't bind to 'focusableWhenDisabled' since it isn't a known property of 'button'/,
    },
  },
  {
    name: "splitter-positive",
    family: "splitter",
    template: `<div ogSplitter #root="ogSplitter" [(layout)]="layout" [orientation]="axis()" keyboardStep="10" (layoutCommit)="committed($event)"><aside ogSplitterPanel #side="ogSplitterPanel" value="sidebar" defaultSize="25" min="15" max="40" collapsible collapsedSize="4" (click)="observeState(root.state, side.state)"></aside><div ogSplitterHandle primary="after" disabled aria-label="Resize"></div><main ogSplitterPanel [defaultSize]="75" [min]="30" [collapsible]="false" ogSplitter orientation="vertical"><section ogSplitterPanel id="editor" defaultSize="70"></section></main></div>`,
  },
  {
    name: "splitter-panel-default-size-missing",
    family: "splitter",
    template: `<div ogSplitter><div ogSplitterPanel value="a"></div></div>`,
    expected: {
      code: -998008,
      span: "div",
      message: /Required input 'defaultSize' from directive OrigamiSplitterPanel must be specified/,
    },
  },
  {
    name: "splitter-panel-default-size-undefined",
    family: "splitter",
    template: `<div ogSplitter><div ogSplitterPanel [defaultSize]="maybe()"></div></div>`,
    expected: {
      code: 2322,
      span: "defaultSize",
      message: /undefined.*not assignable to type 'string \| number'/s,
    },
  },
  {
    name: "splitter-layout-strings",
    family: "splitter",
    template: `<div ogSplitter [layout]="sizes()"></div>`,
    expected: {
      code: 2322,
      span: "layout",
      message: /not assignable to type 'Readonly<Record<string, number>>'/,
    },
  },
  {
    name: "splitter-orientation-string",
    family: "splitter",
    template: `<div ogSplitter orientation="diagonal"></div>`,
    expected: {
      code: 2322,
      span: "orientation",
      message: /"diagonal"' is not assignable to type 'OrigamiSplitterOrientation'/,
    },
  },
  {
    name: "splitter-commit-output",
    family: "splitter",
    template: `<div ogSplitter (layoutCommit)="wrongOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /'Readonly<Record<string, number>>' is not assignable to parameter of type 'number'/,
    },
  },
  {
    name: "splitter-handle-primary-string",
    family: "splitter",
    template: `<div ogSplitter><div ogSplitterHandle primary="start"></div></div>`,
    expected: {
      code: 2322,
      span: "primary",
      message: /"start"' is not assignable to type 'OrigamiSplitterHandlePrimary'/,
    },
  },
  {
    name: "reorder-positive",
    family: "reorder",
    template: `<div ogReorderList #list="ogReorderList" [(value)]="ids" (valueChange)="idsOutput($event)" (touch)="touched()" [messages]="messages" disabled (click)="list.focus({ preventScroll: true }); idsOutput(list.state.value()); observeState(list.state)"><ul>@for (id of list.state.value(); track id) {<li ogReorderItem #item="ogReorderItem" [value]="id" label="Row" [disabled]="false">{{ id }}<button ogReorderGrip #grip="ogReorderGrip" aria-label="Reorder"></button><button ogReorderMove="up" #up="ogReorderMove" aria-label="Up"></button><button [ogReorderMove]="direction()" aria-label="Down"></button></li>}</ul><p ogReorderInstructions #instructions="ogReorderInstructions" id="reorder-help"></p><p ogReorderInstructions [id]="text()"></p><div ogReorderStatus #status="ogReorderStatus"></div></div><div ogReorderList [formField]="form.ids" (touch)="touched()"><p ogReorderItem [value]="text()" [label]="null"></p></div><div ogReorderList [formField]="form.frozen"></div><div ogReorderList #counts="ogReorderList" [formField]="form.counts" (click)="countsOutput(counts.state.value()); activeOutput(counts.state.active())"><p ogReorderItem [value]="1" disabled></p></div><div ogReorderList [(value)]="flags"><p ogReorderItem [value]="true"></p></div>`,
  },
  {
    name: "reorder-move-direction",
    family: "reorder",
    template: `<div ogReorderList><p ogReorderItem value="a"><button ogReorderMove="sideways"></button></p></div>`,
    expected: {
      code: 2322,
      span: "ogReorderMove",
      message: /"sideways"' is not assignable to type 'OrigamiReorderDirection'/,
    },
  },
  {
    name: "reorder-instructions-id",
    family: "reorder",
    template: `<div ogReorderList><p ogReorderInstructions [id]="1"></p></div>`,
    expected: {
      code: 2322,
      span: "id",
      message: /'number' is not assignable to type 'string'/,
    },
  },
  {
    name: "reorder-move-on-div",
    family: "reorder",
    template: `<div ogReorderList><p ogReorderItem value="a"><span [ogReorderMove]="direction()"></span></p></div>`,
    expected: {
      code: -998002,
      span: `[ogReorderMove]="direction()"`,
      message: /Can't bind to 'ogReorderMove' since it isn't a known property of 'span'/,
    },
  },
  {
    name: "reorder-item-value-missing",
    family: "reorder",
    template: `<div ogReorderList><p ogReorderItem>Row</p></div>`,
    expected: {
      code: -998008,
      span: "p",
      message: /Required input 'value' from directive OrigamiReorderItem must be specified/,
    },
  },
  {
    name: "reorder-item-value-undefined",
    family: "reorder",
    template: `<div ogReorderList><p ogReorderItem [value]="maybe()">Row</p></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /undefined.*not assignable to type 'string \| number \| boolean'/s,
    },
  },
  {
    name: "reorder-item-value-object",
    family: "reorder",
    template: `<div ogReorderList><p ogReorderItem [value]="record()">Row</p></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /'\{ id: string; \}' is not assignable to type 'string \| number \| boolean'/,
    },
  },
  {
    name: "reorder-form-scalar",
    family: "reorder",
    template: `<div ogReorderList [formField]="form.name"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /Type 'string' is not assignable to type 'readonly/,
    },
  },
  {
    name: "reorder-form-objects",
    family: "reorder",
    template: `<div ogReorderList [formField]="form.rows"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /'\{ id: string; \}' is not assignable to type 'string \| number \| boolean'/,
    },
  },
  {
    name: "reorder-form-number-state",
    family: "reorder",
    template: `<div ogReorderList #counts="ogReorderList" [formField]="form.counts" (click)="idsOutput(counts.state.value())"></div>`,
    expected: {
      code: 2345,
      span: "value",
      message: /readonly number\[\].*not assignable to parameter of type 'readonly string\[\]'/s,
    },
  },
  {
    name: "reorder-string-model",
    family: "reorder",
    template: `<div ogReorderList [(value)]="text"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /Type 'string' is not assignable to type 'readonly/,
    },
  },
  {
    name: "reorder-output",
    family: "reorder",
    template: `<div ogReorderList [(value)]="ids" (valueChange)="wrongOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /'readonly string\[\]' is not assignable to parameter of type 'string\[\]'/,
    },
  },
  {
    name: "reorder-own-model-positive",
    family: "reorder-own-model",
    template: `<app-ticket-order #order [formField]="form.tickets" (touch)="touched()" (click)="order.focus()"><p ogReorderItem value="a"></p></app-ticket-order>`,
  },
  {
    name: "reorder-own-model-string",
    family: "reorder-own-model",
    template: `<app-ticket-order [formField]="form.name"></app-ticket-order>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /Type 'string' is not assignable to type 'readonly string\[\]'/,
    },
  },
  {
    name: "scroll-area-positive",
    family: "scroll-area",
    template: `<div ogScrollArea #area="ogScrollArea" [hideDelay]="delay()" (click)="observeOverflow(area.state.overflowY()); observeState(area.state)"><div ogScrollAreaViewport><div ogScrollAreaContent>Text</div></div><div ogScrollAreaScrollbar [orientation]="axis()"><div ogScrollAreaThumb></div></div><div ogScrollAreaScrollbar orientation="vertical"><div ogScrollAreaThumb></div></div></div><div ogScrollArea hideDelay="300"></div>`,
  },
  {
    name: "scroll-area-orientation",
    family: "scroll-area",
    template: `<div ogScrollArea><div ogScrollAreaScrollbar [orientation]="diagonal()"></div></div>`,
    expected: {
      code: 2322,
      span: "orientation",
      message: /Type 'string' is not assignable to type 'OrigamiScrollAreaOrientation'/,
    },
  },
  {
    name: "scroll-area-scrollbar-state",
    family: "scroll-area",
    template: `<div ogScrollArea><div ogScrollAreaScrollbar #bar="ogScrollAreaScrollbar"></div></div>`,
    expected: {
      code: -998003,
      span: "ogScrollAreaScrollbar",
      message: /No directive found with exportAs 'ogScrollAreaScrollbar'/,
    },
  },
  {
    name: "avatar-positive",
    family: "avatar",
    template: `<span ogAvatar #avatar="ogAvatar" (click)="observeStatus(avatar.state.status()); observeState(avatar.state)"><span ogAvatarFallback aria-hidden="true">TM</span><img ogAvatarImage [src]="photo()" alt="" /></span><span ogAvatar><img ogAvatarImage src="/avatar.png" alt="Theo" /><img ogAvatarImage [src]="null" alt="" /></span>`,
  },
  {
    name: "avatar-src-number",
    family: "avatar",
    template: `<span ogAvatar><img ogAvatarImage [src]="count()" alt="" /></span>`,
    expected: {
      code: 2322,
      span: "src",
      message: /Type 'number' is not assignable to type 'string'/,
    },
  },
  {
    name: "avatar-image-state",
    family: "avatar",
    template: `<span ogAvatar><img ogAvatarImage #image="ogAvatarImage" alt="" /></span>`,
    expected: {
      code: -998003,
      span: "ogAvatarImage",
      message: /No directive found with exportAs 'ogAvatarImage'/,
    },
  },
  {
    name: "select-positive",
    family: "select",
    template: `<div ogSelect #select="ogSelect" [(value)]="count" (valueChange)="countOutput($event)" [(open)]="open"><button ogSelectTrigger id="count" disabled focusableWhenDisabled (click)="countOutput(select.state.value()); observeRecord(select.state.selectedOption()); observeBoolean(select.state.open())">Count</button><div ogSelectContent side="block-start" align="end" [gap]="4"><div ogSelectOption #one="ogSelectOption" [value]="1" label="One" disabled (click)="observeOption(one.state)">One</div><div ogSelectOption value="1">String one</div></div></div><div ogSelect [(value)]="agree" (valueChange)="agreeOutput($event)"><div ogSelectOption [value]="true">Yes</div></div><div ogSelect [value]="size()" (valueChange)="size.set($event)"><div ogSelectOption value="m">M</div></div>`,
  },
  {
    name: "select-form-positive",
    family: "select",
    template: `<div ogField><span ogFieldLabel>Priority</span><div ogSelect #priority="ogSelect" [formField]="form.priority" (touch)="touched()" (click)="priority.focus({ preventScroll: true }); countOutput(priority.state.value()); countOutput(priority.value())"><button ogSelectTrigger>Priority</button><div ogSelectContent><div ogSelectOption [value]="1">Low</div></div></div><p ogFieldDescription>How urgent</p></div><div ogSelect #agree="ogSelect" [formField]="form.agree" (click)="agree.focus(); agreeOutput(agree.state.value())"><div ogSelectOption [value]="true">Yes</div></div><div ogSelect #size="ogSelect" [formField]="form.size" (click)="stringOutput(size.state.value())"><div ogSelectOption value="m">M</div></div>`,
  },
  {
    name: "select-form-number",
    family: "select",
    template: `<div ogSelect #priority="ogSelect" [formField]="form.priority" (click)="stringOutput(priority.state.value())"></div>`,
    expected: {
      code: 2345,
      span: "value",
      message: /number \| null.*not assignable to parameter of type 'string \| null'/s,
    },
  },
  {
    name: "select-form-boolean",
    family: "select",
    template: `<div ogSelect #agree="ogSelect" [formField]="form.agree" (click)="countOutput(agree.state.value())"></div>`,
    expected: {
      code: 2345,
      span: "value",
      message: /boolean \| null.*not assignable to parameter of type 'number \| null'/s,
    },
  },
  {
    name: "select-form-string",
    family: "select",
    template: `<div ogSelect #size="ogSelect" [formField]="form.size" (click)="agreeOutput(size.state.value())"></div>`,
    expected: {
      code: 2345,
      span: "value",
      message: /string \| null.*not assignable to parameter of type 'boolean \| null'/s,
    },
  },
  {
    name: "select-form-object",
    family: "select",
    template: `<div ogSelect [formField]="form.shape"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /not assignable to type 'string \| number \| boolean \| null'/s,
    },
  },
  {
    name: "select-form-array",
    family: "select",
    template: `<div ogSelect [formField]="form.tags"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /string\[\]/,
    },
  },
  {
    name: "select-form-state-input",
    family: "select",
    template: `<div ogSelect [required]="true"></div>`,
    expected: {
      code: -998002,
      span: '[required]="true"',
      message: /Can't bind to 'required' since it isn't a known property of 'div'/,
    },
  },
  {
    name: "select-output",
    family: "select",
    template: `<div ogSelect [(value)]="count" (valueChange)="stringOutput($event)"></div>`,
    expected: {
      code: 2345,
      span: "$event",
      message: /number \| null.*not assignable to parameter of type 'string \| null'/s,
    },
  },
  {
    name: "select-state-value",
    family: "select",
    template: `<div ogSelect #select="ogSelect" [(value)]="count"><button ogSelectTrigger (click)="stringOutput(select.state.value())"></button></div>`,
    expected: {
      code: 2345,
      span: "value",
      message: /number \| null.*not assignable to parameter of type 'string \| null'/s,
    },
  },
  {
    name: "select-object-value",
    family: "select",
    template: `<div ogSelect [(value)]="shape"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /not assignable to type 'string \| number \| boolean \| null'/s,
    },
  },
  {
    name: "select-option-value",
    family: "select",
    template: `<div ogSelect><div ogSelectOption>Missing</div></div>`,
    expected: {
      code: -998008,
      span: "div",
      message: /Required input 'value' from directive OrigamiSelectOption must be specified/,
    },
  },
  {
    name: "select-trigger-state",
    family: "select",
    template: `<div ogSelect #select="ogSelect" [(value)]="count"><button ogSelectTrigger #trigger="ogSelectTrigger" (click)="countOutput(trigger.state.value())"></button></div>`,
    expected: {
      code: 2339,
      span: "state",
      message: /Property 'state' does not exist on type 'OrigamiSelectTrigger'/,
    },
  },
  {
    name: "combobox-positive",
    family: "combobox",
    template: `<div ogCombobox #box="ogCombobox" [(value)]="count" (valueChange)="countOutput($event)" [(query)]="query" (queryChange)="queryOutput($event)" [(open)]="open" disabled><input ogComboboxInput #input="ogComboboxInput" id="planet" aria-label="Planet" /><button ogComboboxTrigger #button="ogComboboxTrigger" id="planets" aria-label="Planets" (click)="countOutput(box.state.value()); queryOutput(box.state.query()); observeBoolean(box.state.open()); observeBoolean(box.state.disabled())"></button><div ogComboboxContent #list="ogComboboxContent" side="block-start" align="end" [gap]="4" (click)="observeBoolean(list.state.open())"><div ogComboboxOption #one="ogComboboxOption" [value]="1" label="One" disabled id="one" (click)="observeOption(one.state)">One</div></div></div>`,
  },
  {
    name: "combobox-form-positive",
    family: "combobox",
    template: `<div ogField><label ogFieldLabel>Planet</label><div ogCombobox #planet="ogCombobox" [formField]="form.planet" [(query)]="query" (touch)="touched()" (click)="planet.focus({ preventScroll: true }); countOutput(planet.state.value()); countOutput(planet.value())"><input ogComboboxInput /><div ogComboboxContent><div ogComboboxOption [value]="1">Mercury</div></div></div></div><div ogCombobox #code="ogCombobox" [formField]="form.code" (click)="stringOutput(code.state.value())"></div>`,
  },
  {
    name: "combobox-form-number",
    family: "combobox",
    template: `<div ogCombobox #planet="ogCombobox" [formField]="form.planet" (click)="stringOutput(planet.state.value())"></div>`,
    expected: {
      code: 2345,
      span: "value",
      message: /number \| null.*not assignable to parameter of type 'string \| null'/s,
    },
  },
  {
    name: "combobox-object-value",
    family: "combobox",
    template: `<div ogCombobox [(value)]="shape"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /not assignable to type 'string \| number \| boolean \| null'/s,
    },
  },
  {
    name: "combobox-multiple-positive",
    family: "combobox",
    template: `<div ogComboboxMultiple #box="ogComboboxMultiple" [(value)]="counts" (valueChange)="countsOutput($event)" [(query)]="query" (queryChange)="queryOutput($event)" [(open)]="open" (touch)="touched()" disabled><div ogComboboxChips #chips="ogComboboxChips" aria-label="Chosen">@for (count of box.state.value(); track count) {<span ogComboboxChip #chip="ogComboboxChip" [value]="count">{{ count }}<button ogComboboxChipRemove #remove="ogComboboxChipRemove" aria-label="Remove">×</button></span>}<input ogComboboxInput aria-label="Planets" /></div><button ogComboboxTrigger aria-label="All planets" (click)="countsOutput(box.state.value()); queryOutput(box.state.query()); observeBoolean(box.state.open()); observeBoolean(box.state.disabled()); box.focus({ preventScroll: true })"></button><div ogComboboxContent><div ogComboboxOption #one="ogComboboxOption" [value]="1" (click)="observeOption(one.state)">One</div></div></div>`,
  },
  {
    name: "combobox-multiple-form-positive",
    family: "combobox",
    template: `<div ogField><label ogFieldLabel>Countries</label><div ogComboboxMultiple #countries="ogComboboxMultiple" [formField]="form.countries" (touch)="touched()" (click)="countries.focus(); stringsOutput(countries.state.value()); stringsOutput(countries.value())"><input ogComboboxInput /></div></div><div ogComboboxMultiple #ids="ogComboboxMultiple" [formField]="form.ids" (click)="countsOutput(ids.state.value())"></div>`,
  },
  {
    name: "combobox-multiple-form-number",
    family: "combobox",
    template: `<div ogComboboxMultiple #ids="ogComboboxMultiple" [formField]="form.ids" (click)="stringsOutput(ids.state.value())"></div>`,
    expected: {
      code: 2345,
      span: "value",
      message: /readonly number\[\].*not assignable to parameter of type 'readonly string\[\]'/s,
    },
  },
  {
    name: "combobox-multiple-form-scalar",
    family: "combobox",
    template: `<div ogComboboxMultiple [formField]="form.planet"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /number \| null/,
    },
  },
  {
    name: "combobox-multiple-scalar-value",
    family: "combobox",
    template: `<div ogComboboxMultiple [(value)]="count"></div>`,
    expected: {
      code: 2322,
      span: "value",
      message: /number \| null/,
    },
  },
  {
    name: "combobox-chip-value",
    family: "combobox",
    template: `<div ogComboboxMultiple><div ogComboboxChips><span ogComboboxChip>Missing</span></div></div>`,
    expected: {
      code: -998008,
      span: "span",
      message: /Required input 'value' from directive OrigamiComboboxChip must be specified/,
    },
  },
  {
    name: "combobox-option-value",
    family: "combobox",
    template: `<div ogCombobox><div ogComboboxOption>Missing</div></div>`,
    expected: {
      code: -998008,
      span: "div",
      message: /Required input 'value' from directive OrigamiComboboxOption must be specified/,
    },
  },
  {
    name: "combobox-input-state",
    family: "combobox",
    template: `<div ogCombobox [(value)]="count"><input ogComboboxInput #input="ogComboboxInput" (click)="countOutput(input.state.value())" /></div>`,
    expected: {
      code: 2339,
      span: "state",
      message: /Property 'state' does not exist on type 'OrigamiComboboxInput'/,
    },
  },
  {
    name: "combobox-trigger-state",
    family: "combobox",
    template: `<div ogCombobox [(value)]="count"><button ogComboboxTrigger #button="ogComboboxTrigger" (click)="countOutput(button.state.value())"></button></div>`,
    expected: {
      code: 2339,
      span: "state",
      message: /Property 'state' does not exist on type 'OrigamiComboboxTrigger'/,
    },
  },
  {
    name: "select-multiple-positive",
    family: "select",
    template: `<div ogSelectMultiple #pick="ogSelectMultiple" [(value)]="counts" (valueChange)="countsOutput($event)" [(open)]="open"><button ogSelectTrigger (click)="countsOutput(pick.state.value()); observeRecords(pick.state.selectedOptions()); observeBoolean(pick.state.open()); observeBoolean(pick.state.disabled())">{{ pick.state.value().length }} selected</button><div ogSelectContent><div ogSelectOption #one="ogSelectOption" [value]="1" label="One" (click)="observeOption(one.state)">One</div></div></div>`,
  },
  {
    name: "select-multiple-form-positive",
    family: "select",
    template: `<div ogField><span ogFieldLabel>Labels</span><div ogSelectMultiple #ids="ogSelectMultiple" [formField]="form.ids" (touch)="touched()" (click)="ids.focus({ preventScroll: true }); countsOutput(ids.state.value()); countsOutput(ids.value()); observeRecords(ids.state.selectedOptions())"><button ogSelectTrigger>Labels</button><div ogSelectContent><div ogSelectOption [value]="1">One</div></div></div></div><div ogSelectMultiple #tags="ogSelectMultiple" [formField]="form.tags" (click)="tags.focus(); tagsOutput(tags.state.value())"><div ogSelectOption value="a">A</div></div><div ogSelectMultiple #flags="ogSelectMultiple" [formField]="form.flags" (click)="flagsOutput(flags.state.value())"><div ogSelectOption [value]="true">Yes</div></div>`,
  },
  {
    name: "select-multiple-form-number",
    family: "select",
    template: `<div ogSelectMultiple #ids="ogSelectMultiple" [formField]="form.ids" (click)="tagsOutput(ids.state.value())"></div>`,
    expected: {
      code: 2345,
      span: "value",
      message: /readonly number\[\].*not assignable to parameter of type 'readonly string\[\]'/s,
    },
  },
  {
    name: "select-multiple-form-scalar",
    family: "select",
    template: `<div ogSelectMultiple [formField]="form.priority"></div>`,
    expected: {
      code: 2322,
      span: "formField",
      message: /number \| null/,
    },
  },
  {
    name: "state-positive",
    family: "state",
    template: `<section ogAccordionSingle><article ogAccordionItem #item="ogAccordionItem" (click)="observeCollapsible(item.state); observeBoolean(item.state.expanded()); observeBoolean(item.state.disabled())"><div ogAccordionPanel #panel="ogAccordionPanel" (click)="observePresence(panel.state); observeBoolean(panel.state.open())"></div></article></section><section ogCollapsible><div ogCollapsiblePanel #collapsiblePanel="ogCollapsiblePanel" (click)="observePresence(collapsiblePanel.state); observeBoolean(collapsiblePanel.state.open())"></div></section><div ogToggleGroupSingle><button ogToggleGroupItem value="bold" #toggleItem="ogToggleGroupItem" (click)="observeToggle(toggleItem.state); observeBoolean(toggleItem.state.checked()); observeBoolean(toggleItem.state.disabled())">Bold</button></div>`,
  },
  {
    name: "accordion-item-state",
    family: "state",
    template: `<section ogAccordionSingle><article ogAccordionItem #item="ogAccordionItem" (click)="observePresence(item.state)"></article></section>`,
    expected: {
      code: 2345,
      span: "state",
      message:
        /'OrigamiCollapsibleState' is not assignable to parameter of type 'OrigamiPresenceState'/,
    },
  },
  {
    name: "accordion-panel-state",
    family: "state",
    template: `<section ogAccordionSingle><article ogAccordionItem><div ogAccordionPanel #panel="ogAccordionPanel" (click)="observeCollapsible(panel.state)"></div></article></section>`,
    expected: {
      code: 2345,
      span: "state",
      message:
        /'OrigamiPresenceState' is not assignable to parameter of type 'OrigamiCollapsibleState'/,
    },
  },
  {
    name: "collapsible-panel-state",
    family: "state",
    template: `<section ogCollapsible><div ogCollapsiblePanel #collapsiblePanel="ogCollapsiblePanel" (click)="observeToggle(collapsiblePanel.state)"></div></section>`,
    expected: {
      code: 2345,
      span: "state",
      message: /'OrigamiPresenceState' is not assignable to parameter of type 'OrigamiToggleState'/,
    },
  },
  {
    name: "toggle-group-item-state",
    family: "state",
    template: `<div ogToggleGroupSingle><button ogToggleGroupItem value="bold" #toggleItem="ogToggleGroupItem" (click)="observeCollapsible(toggleItem.state)">Bold</button></div>`,
    expected: {
      code: 2345,
      span: "state",
      message:
        /'OrigamiToggleState' is not assignable to parameter of type 'OrigamiCollapsibleState'/,
    },
  },
];
const templateEvidence = [];
// Red controls only: a comma-separated list of template case names runs just those, so a mutation
// that makes several negatives legal is checked against each on its own. Unset, every case runs.
const selectedTemplates = process.env.ORIGAMI_TEMPLATE_CASES?.split(",");

// A selection that names no case or an unknown one is a mistake, not an empty pass: fail before
// any case runs or any evidence is written.
if (selectedTemplates !== undefined) {
  const known = new Set(templates.map((variant) => variant.name));
  const unknown = selectedTemplates.filter((name) => !known.has(name));

  if (selectedTemplates.join("") === "" || unknown.length > 0) {
    console.error(
      `ORIGAMI_TEMPLATE_CASES names no known template case: ${JSON.stringify(unknown)}`,
    );
    process.exit(1);
  }
}

for (const variant of templates) {
  if (selectedTemplates !== undefined && !selectedTemplates.includes(variant.name)) {
    continue;
  }

  const family = families[variant.family];
  const templateFile = path.join(directory, `${variant.name}.ts`);
  const source = `
import { Component, signal } from "@angular/core";
${family.imports}
@Component({ selector: "strict-mode-proof", imports: [${family.directives}], template: \`${variant.template}\` })
export class StrictModeProof {${family.members}
}
`;
  // A composer's own declaration error points into the family's imports, not the template.
  let region = variant.template;

  if (variant.expected?.inImports) {
    region = family.imports;
  }

  const regionStart = source.indexOf(region);

  await writeFile(templateFile, source);

  const compiled = performCompilation({
    rootNames: [templateFile],
    options: {
      ...options,
      noEmit: false,
      outDir: path.join(directory, "emit", variant.name),
      strictTemplates: true,
      strictInjectionParameters: true,
      strictInputAccessModifiers: true,
      compilationMode: "full",
    },
  });
  const errors = compiled.diagnostics.filter(
    (item) => item.category === ts.DiagnosticCategory.Error,
  );
  const diagnostics = [];

  for (const error of errors) {
    let span = null;

    if (error.file && typeof error.start === "number" && typeof error.length === "number") {
      span = {
        fileName: error.file.fileName,
        start: error.start,
        text: error.file.text.slice(error.start, error.start + error.length),
      };
    }

    diagnostics.push({
      code: error.code,
      message: ts.flattenDiagnosticMessageText(error.messageText, "\n"),
      span,
    });
  }

  if (variant.expected) {
    assert.equal(diagnostics.length, 1, `${variant.name}: exactly one intended diagnostic`);

    const [actual] = diagnostics;

    assert.equal(actual.code, variant.expected.code, `${variant.name}: ${actual.message}`);
    assert.match(actual.message, variant.expected.message);
    assert.ok(actual.span, `${variant.name}: diagnostic has a source location`);
    assert.equal(actual.span.fileName, templateFile);
    assert.equal(actual.span.text, variant.expected.span);
    assert.ok(
      actual.span.start >= regionStart && actual.span.start < regionStart + region.length,
      `${variant.name}: diagnostic must point into the intended template or composer`,
    );
  } else {
    assert.deepEqual(diagnostics, [], `${variant.name}: valid control must compile`);
  }

  templateEvidence.push({ name: variant.name, negative: Boolean(variant.expected), diagnostics });
}

await mkdir(".acceptance-evidence", { recursive: true });
await writeFile(
  ".acceptance-evidence/type-and-template-results.json",
  JSON.stringify({ negativeEvidence, templateEvidence }, null, 2),
);
console.log(
  `P2: strict public positives; ${negativeEvidence.length} negatives each failing on exactly its own statement; ${templateEvidence.length} genuine AOT template checks passed.`,
);
