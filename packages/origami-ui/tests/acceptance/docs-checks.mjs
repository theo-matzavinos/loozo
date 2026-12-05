import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { inventory } from "./inventory.mjs";

const options = process.argv.slice(2);

for (const option of options) {
  assert.equal(option, "--audit", `Unknown option: ${option}`);
}

const audit = options.includes("--audit");
const require = createRequire(path.resolve(".scratch/consumer/package.json"));
const packagePath = require.resolve("@loozo/origami-ui/package.json");
const packageDirectory = path.dirname(packagePath);
const manifest = JSON.parse(await readFile(packagePath, "utf8"));
const authored = [];

async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      await collect(filename);
    }

    if (entry.isFile() && filename.endsWith(".ts")) {
      const text = await readFile(filename, "utf8");

      authored.push({ filename, text, sha256: createHash("sha256").update(text).digest("hex") });
    }
  }
}

// Only the library's authored entrypoint trees; the package directory also holds dependencies,
// builds, the scratch consumer, tests and acceptance seeds.
for (const directory of [
  "src",
  "utils/src",
  "collection/src",
  "presence/src",
  "collapsible/src",
  "accordion/src",
  "popover/src",
  "toggle/src",
  "tabs/src",
  "toggle-group/src",
  "toolbar/src",
  "radio-group/src",
  "button/src",
  "tooltip/src",
  "field/src",
  "checkbox/src",
  "switch/src",
  "dialog/src",
  "select/src",
  "calendar/src",
  "date-field/src",
  "date-picker/src",
  "menu/src",
  "toast/src",
  "slider/src",
  "number-field/src",
  "otp-field/src",
  "combobox/src",
  "file-field/src",
  "progress/src",
  "avatar/src",
  "scroll-area/src",
  "meter/src",
  "query-field/src",
  "pagination/src",
  "menubar/src",
  "stepper/src",
  "toc/src",
  "sort/src",
  "fieldset/src",
  "checkbox-group/src",
  "password-field/src",
  "rating/src",
  "hover-card/src",
  "tree/src",
  "autocomplete/src",
  "navigation-menu/src",
  "color/src",
  "splitter/src",
  "carousel/src",
  "reorder/src",
]) {
  await collect(directory);
}

const authoredComments = [];

for (const file of authored) {
  const source = ts.createSourceFile(file.filename, file.text, ts.ScriptTarget.Latest, true);

  function visit(node) {
    const comments = ts.getJSDocCommentsAndTags(node).filter(ts.isJSDoc);

    for (const comment of comments) {
      authoredComments.push({
        file: file.filename,
        position: comment.pos,
        text: comment.getText(source),
      });
    }

    ts.forEachChild(node, visit);
  }

  visit(source);
}

function normalize(text) {
  return text.replace(/\s+/g, " ").replace(/\*/g, "").trim();
}

const directiveDefaults = {
  "OrigamiPresence.present": ["false", /\bfalse\b/i],
  "OrigamiCollectionItem.value": ["generated value", /generat|unique|opaque/i],
  "OrigamiCollapsible.expanded": ["false", /\bfalse\b/i],
  "OrigamiCollapsible.disabled": ["false", /\bfalse\b/i],
  "OrigamiCollapsible.hiding": ["hidden", /hidden/i],
  "OrigamiCollapsibleTrigger.id": ["owner-derived generated ID", /generat|owner.derived/i],
  "OrigamiCollapsiblePanel.id": ["owner-derived generated ID", /generat|owner.derived/i],
  "OrigamiAccordionSingle.value": ["null", /\bnull\b/i],
  "OrigamiAccordionSingle.disabled": ["false", /\bfalse\b/i],
  "OrigamiAccordionSingle.collapsible": ["false", /\bfalse\b/i],
  "OrigamiAccordionMultiple.value": ["empty array", /empty|\[\]/i],
  "OrigamiAccordionMultiple.disabled": ["false", /\bfalse\b/i],
  "OrigamiAccordionItem.value": ["generated value", /generat|unique|opaque/i],
  "OrigamiAccordionItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiAccordionItem.hiding": ["hidden", /hidden/i],
  "OrigamiAccordionTrigger.id": ["owner-derived generated ID", /generat|owner.derived/i],
  "OrigamiAccordionPanel.id": ["owner-derived generated ID", /generat|owner.derived/i],
  "OrigamiPopover.open": ["false", /\bfalse\b/i],
  "OrigamiPopover.disabled": ["false", /\bfalse\b/i],
  "OrigamiPopover.dismissible": ["true", /\btrue\b/i],
  "OrigamiPopoverTrigger.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiPopoverAnchor.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiPopoverContent.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiPopoverContent.side": ["block-end", /block.?end/i],
  "OrigamiPopoverContent.align": ["start", /\bstart\b/i],
  "OrigamiPopoverContent.gap": ["0 CSS px", /\b0\b|\bzero\b/i],
  "OrigamiToggle.checked": ["false", /\bfalse\b/i],
  "OrigamiToggle.disabled": ["false", /\bfalse\b/i],
  "OrigamiToggle.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiToggle.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiTabs.value": ["null", /\bnull\b/i],
  "OrigamiTabs.disabled": ["false", /\bfalse\b/i],
  "OrigamiTabs.orientation": ["horizontal", /\bhorizontal\b/i],
  "OrigamiTabs.activation": ["automatic", /\bautomatic\b/i],
  "OrigamiTabsTrigger.value": ["required", /required/i],
  "OrigamiTabsPanel.value": ["required", /required/i],
  "OrigamiTabsTrigger.disabled": ["false", /\bfalse\b/i],
  "OrigamiToggleGroupSingle.value": ["null", /\bnull\b/i],
  "OrigamiToggleGroupSingle.disabled": ["false", /\bfalse\b/i],
  "OrigamiToggleGroupSingle.orientation": ["horizontal", /\bhorizontal\b/i],
  "OrigamiToggleGroupSingle.deselectable": ["false", /\bfalse\b/i],
  "OrigamiToggleGroupMultiple.value": ["empty array", /empty|\[\]/i],
  "OrigamiToggleGroupMultiple.disabled": ["false", /\bfalse\b/i],
  "OrigamiToggleGroupMultiple.orientation": ["horizontal", /\bhorizontal\b/i],
  "OrigamiToggleGroupItem.value": ["required", /required/i],
  "OrigamiToggleGroupItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiToggleGroupItem.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiToolbar.orientation": ["horizontal", /\bhorizontal\b/i],
  "OrigamiToolbarItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiToolbarItem.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiToolbarToggle.checked": ["false", /\bfalse\b/i],
  "OrigamiToolbarToggle.disabled": ["false", /\bfalse\b/i],
  "OrigamiToolbarToggle.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiToolbarToggle.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiToolbarPopoverTrigger.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiToolbarPopoverTrigger.disabled": ["false", /\bfalse\b/i],
  "OrigamiToolbarPopoverTrigger.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiToolbarMenuTrigger.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiToolbarMenuTrigger.disabled": ["false", /\bfalse\b/i],
  "OrigamiToolbarMenuTrigger.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiMenubarTrigger.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiMenubarTrigger.disabled": ["false", /\bfalse\b/i],
  "OrigamiMenubarTrigger.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiRadioGroup.value": ["null", /\bnull\b/i],
  "OrigamiRadioGroup.disabled": ["false", /\bfalse\b/i],
  "OrigamiRadioGroupItem.value": ["required", /required/i],
  "OrigamiRadioGroupItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiRadioGroupItem.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiButton.disabled": ["false", /\bfalse\b/i],
  "OrigamiButton.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiTooltip.open": ["false", /\bfalse\b/i],
  "OrigamiTooltip.disabled": ["false", /\bfalse\b/i],
  "OrigamiTooltip.openDelay": ["600 ms", /\b600\b/],
  "OrigamiTooltipContent.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiTooltipContent.side": ["block-start", /block.?start/i],
  "OrigamiTooltipContent.align": ["center", /\bcenter\b/i],
  "OrigamiTooltipContent.gap": ["0 CSS px", /\b0\b|\bzero\b/i],
  "OrigamiHoverCard.open": ["false", /\bfalse\b/i],
  "OrigamiHoverCard.disabled": ["false", /\bfalse\b/i],
  "OrigamiHoverCard.openDelay": ["600 ms", /\b600\b/],
  "OrigamiHoverCard.closeDelay": ["300 ms", /\b300\b/],
  "OrigamiHoverCardContent.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiHoverCardContent.side": ["block-end", /block.?end/i],
  "OrigamiHoverCardContent.align": ["center", /\bcenter\b/i],
  "OrigamiHoverCardContent.gap": ["0 CSS px", /\b0\b|\bzero\b/i],
  "OrigamiNavigationMenu.value": ["null", /\bnull\b/i],
  "OrigamiNavigationMenu.openDelay": ["200 ms", /\b200\b/],
  "OrigamiNavigationMenu.closeDelay": ["150 ms", /\b150\b/],
  "OrigamiNavigationMenuItem.value": ["generated value", /generat|unique|opaque/i],
  "OrigamiNavigationMenuItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiNavigationMenuTrigger.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiNavigationMenuTrigger.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiNavigationMenuPanel.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiCarousel.value": ["null", /\bnull\b/i],
  "OrigamiCarousel.loop": ["false", /\bfalse\b/i],
  "OrigamiCarousel.rotationInterval": ["null", /\bnull\b/i],
  "OrigamiCarousel.roleDescription": ["carousel", /"carousel"/],
  "OrigamiCarousel.slideRoleDescription": ["slide", /"slide"/],
  "OrigamiCarouselViewport.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiFieldLabel.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiFieldControl.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiFieldDescription.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiFieldError.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiCheckbox.checked": ["false", /\bfalse\b/i],
  "OrigamiCheckbox.mixed": ["false", /\bfalse\b/i],
  "OrigamiCheckbox.disabled": ["false", /\bfalse\b/i],
  "OrigamiCheckbox.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiCheckbox.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiSwitch.checked": ["false", /\bfalse\b/i],
  "OrigamiSwitch.disabled": ["false", /\bfalse\b/i],
  "OrigamiSwitch.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiSwitch.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiDialog.open": ["false", /\bfalse\b/i],
  "OrigamiDialog.dismissible": ["true", /\btrue\b/i],
  "OrigamiAlertDialog.open": ["false", /\bfalse\b/i],
  "OrigamiAlertDialog.dismissible": ["true", /\btrue\b/i],
  "OrigamiDialogTrigger.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiDialogTrigger.disabled": ["false", /\bfalse\b/i],
  "OrigamiDialogTrigger.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiDialogContent.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiDialogContent.returnFocus": ["null", /\bnull\b/i],
  "OrigamiDialogTitle.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiDialogDescription.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiDialogClose.disabled": ["false", /\bfalse\b/i],
  "OrigamiDialogClose.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiSelect.value": ["null", /\bnull\b/i],
  "OrigamiSelect.open": ["false", /\bfalse\b/i],
  "OrigamiSelect.disabled": ["false", /\bfalse\b/i],
  "OrigamiSelectMultiple.value": ["empty array", /empty|\[\]/i],
  "OrigamiSelectMultiple.open": ["false", /\bfalse\b/i],
  "OrigamiSelectMultiple.disabled": ["false", /\bfalse\b/i],
  "OrigamiSelectTrigger.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiSelectTrigger.disabled": ["false", /\bfalse\b/i],
  "OrigamiSelectTrigger.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiSelectContent.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiSelectContent.side": ["block-end", /block-end/],
  "OrigamiSelectContent.align": ["start", /\bstart\b/],
  "OrigamiSelectContent.gap": ["0", /\b0\b/],
  "OrigamiSelectOption.value": ["required", /required/i],
  "OrigamiSelectOption.disabled": ["false", /\bfalse\b/i],
  "OrigamiSelectOption.label": ["null", /\bnull\b/i],
  "OrigamiSelectOption.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiCalendar.value": ["null", /\bnull\b/i],
  "OrigamiCalendar.month": ["null", /\bnull\b/i],
  "OrigamiCalendar.minDate": ["null", /\bnull\b/i],
  "OrigamiCalendar.maxDate": ["null", /\bnull\b/i],
  "OrigamiCalendar.dateDisabled": ["none disabled", /none disabled/i],
  "OrigamiCalendar.weekStart": ["null", /\bnull\b/i],
  "OrigamiCalendar.locale": ["LOCALE_ID", /LOCALE_ID/],
  "OrigamiCalendar.today": ["seed", /seed/i],
  "OrigamiCalendar.fixedWeeks": ["false", /\bfalse\b/i],
  "OrigamiCalendar.disabled": ["false", /\bfalse\b/i],
  "OrigamiCalendar.readonly": ["false", /\bfalse\b/i],
  "OrigamiCalendarMultiple.value": ["empty array", /empty|\[\]/i],
  "OrigamiCalendarMultiple.month": ["null", /\bnull\b/i],
  "OrigamiCalendarMultiple.minDate": ["null", /\bnull\b/i],
  "OrigamiCalendarMultiple.maxDate": ["null", /\bnull\b/i],
  "OrigamiCalendarMultiple.dateDisabled": ["none disabled", /none disabled/i],
  "OrigamiCalendarMultiple.weekStart": ["null", /\bnull\b/i],
  "OrigamiCalendarMultiple.locale": ["LOCALE_ID", /LOCALE_ID/],
  "OrigamiCalendarMultiple.today": ["seed", /seed/i],
  "OrigamiCalendarMultiple.fixedWeeks": ["false", /\bfalse\b/i],
  "OrigamiCalendarMultiple.disabled": ["false", /\bfalse\b/i],
  "OrigamiCalendarMultiple.readonly": ["false", /\bfalse\b/i],
  "OrigamiCalendarRange.value": ["null", /\bnull\b/i],
  "OrigamiCalendarRange.month": ["null", /\bnull\b/i],
  "OrigamiCalendarRange.minDate": ["null", /\bnull\b/i],
  "OrigamiCalendarRange.maxDate": ["null", /\bnull\b/i],
  "OrigamiCalendarRange.dateDisabled": ["none disabled", /none disabled/i],
  "OrigamiCalendarRange.weekStart": ["null", /\bnull\b/i],
  "OrigamiCalendarRange.locale": ["LOCALE_ID", /LOCALE_ID/],
  "OrigamiCalendarRange.today": ["seed", /seed/i],
  "OrigamiCalendarRange.fixedWeeks": ["false", /\bfalse\b/i],
  "OrigamiCalendarRange.disabled": ["false", /\bfalse\b/i],
  "OrigamiCalendarRange.readonly": ["false", /\bfalse\b/i],
  "OrigamiCalendar.view": ["days", /"days"/],
  "OrigamiCalendar.columns": ["3", /\b3\b/],
  "OrigamiCalendarMultiple.view": ["days", /"days"/],
  "OrigamiCalendarMultiple.columns": ["3", /\b3\b/],
  "OrigamiCalendarRange.view": ["days", /"days"/],
  "OrigamiCalendarRange.columns": ["3", /\b3\b/],
  "OrigamiMonthCalendar.value": ["null", /\bnull\b/i],
  "OrigamiMonthCalendar.month": ["null", /\bnull\b/i],
  "OrigamiMonthCalendar.view": ["months", /"months"/],
  "OrigamiMonthCalendar.minMonth": ["null", /\bnull\b/i],
  "OrigamiMonthCalendar.maxMonth": ["null", /\bnull\b/i],
  "OrigamiMonthCalendar.monthDisabled": ["none disabled", /none disabled/i],
  "OrigamiMonthCalendar.locale": ["LOCALE_ID", /LOCALE_ID/],
  "OrigamiMonthCalendar.today": ["seed", /seed/i],
  "OrigamiMonthCalendar.columns": ["3", /\b3\b/],
  "OrigamiMonthCalendar.disabled": ["false", /\bfalse\b/i],
  "OrigamiMonthCalendar.readonly": ["false", /\bfalse\b/i],
  "OrigamiCalendarCell.date": ["required", /required/i],
  "OrigamiCalendarHeading.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiDateField.value": ["null", /\bnull\b/i],
  "OrigamiDateField.locale": ["LOCALE_ID", /LOCALE_ID/],
  "OrigamiDateField.disabled": ["false", /\bfalse\b/i],
  "OrigamiDateField.readonly": ["false", /\bfalse\b/i],
  "OrigamiDateFieldSegment.segment": ["required", /required/i],
  "OrigamiDateFieldSegment.placeholder": ["null", /\bnull\b/i],
  "OrigamiTimeField.value": ["null", /\bnull\b/i],
  "OrigamiTimeField.locale": ["LOCALE_ID", /LOCALE_ID/],
  "OrigamiTimeField.precision": ['"minute"', /"minute"/],
  "OrigamiTimeField.hourCycle": ["null", /\bnull\b/i],
  "OrigamiTimeField.disabled": ["false", /\bfalse\b/i],
  "OrigamiTimeField.readonly": ["false", /\bfalse\b/i],
  "OrigamiMenu.open": ["false", /\bfalse\b/i],
  "OrigamiMenu.disabled": ["false", /\bfalse\b/i],
  "OrigamiMenuTrigger.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiMenuTrigger.disabled": ["false", /\bfalse\b/i],
  "OrigamiMenuTrigger.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiMenuContent.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiMenuContent.side": ["block-end", /block-end/],
  "OrigamiMenuContent.align": ["start", /\bstart\b/],
  "OrigamiMenuContent.gap": ["0", /\b0\b/],
  "OrigamiMenuItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiMenuItem.label": ["null", /\bnull\b/i],
  "OrigamiMenuCheckboxItem.checked": ["false", /\bfalse\b/i],
  "OrigamiMenuCheckboxItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiMenuCheckboxItem.label": ["null", /\bnull\b/i],
  "OrigamiMenuRadioGroup.value": ["null", /\bnull\b/i],
  "OrigamiMenuRadioItem.value": ["required", /required/i],
  "OrigamiMenuRadioItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiMenuRadioItem.label": ["null", /\bnull\b/i],
  "OrigamiMenuLink.label": ["null", /\bnull\b/i],
  "OrigamiMenuGroupLabel.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiMenuSub.open": ["false", /\bfalse\b/i],
  "OrigamiMenuSub.disabled": ["false", /\bfalse\b/i],
  "OrigamiMenuSubTrigger.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiMenuSubTrigger.disabled": ["false", /\bfalse\b/i],
  "OrigamiMenuSubTrigger.label": ["null", /\bnull\b/i],
  "OrigamiDateTimeField.value": ["null", /\bnull\b/i],
  "OrigamiDateTimeField.locale": ["LOCALE_ID", /LOCALE_ID/],
  "OrigamiDateTimeField.precision": ['"minute"', /"minute"/],
  "OrigamiDateTimeField.hourCycle": ["null", /\bnull\b/i],
  "OrigamiDateTimeField.disabled": ["false", /\bfalse\b/i],
  "OrigamiDateTimeField.readonly": ["false", /\bfalse\b/i],
  "OrigamiDateTimePicker.value": ["null", /\bnull\b/i],
  "OrigamiDateTimePicker.open": ["false", /\bfalse\b/i],
  "OrigamiDateTimePicker.locale": ["LOCALE_ID", /LOCALE_ID/],
  "OrigamiDateTimePicker.precision": ['"minute"', /"minute"/],
  "OrigamiDateTimePicker.hourCycle": ["null", /\bnull\b/i],
  "OrigamiDateTimePicker.disabled": ["false", /\bfalse\b/i],
  "OrigamiDateTimePicker.readonly": ["false", /\bfalse\b/i],
  "OrigamiToastRegion.duration": ["5000", /\b5000\b/],
  "OrigamiToastRegion.limit": ["3", /\b3\b/],
  "OrigamiToastClose.disabled": ["false", /\bfalse\b/i],
  "OrigamiToastClose.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiSlider.value": ["0", /\b0\b/],
  "OrigamiSlider.min": ["undefined, which means 0", /undefined.*\b0\b/i],
  "OrigamiSlider.max": ["undefined, which means 100", /undefined.*\b100\b/i],
  "OrigamiSlider.step": ["1", /\b1\b/],
  "OrigamiSlider.disabled": ["false", /\bfalse\b/i],
  "OrigamiNumberField.value": ["null", /\bnull\b/i],
  "OrigamiNumberField.locale": ["LOCALE_ID", /LOCALE_ID/],
  "OrigamiNumberField.min": ["undefined", /\bundefined\b/i],
  "OrigamiNumberField.max": ["undefined", /\bundefined\b/i],
  "OrigamiNumberField.step": ["1", /\b1\b/],
  "OrigamiNumberField.minimumFractionDigits": ["null", /\bnull\b/i],
  "OrigamiNumberField.maximumFractionDigits": ["null", /\bnull\b/i],
  "OrigamiNumberField.useGrouping": ["true", /\btrue\b/i],
  "OrigamiNumberField.disabled": ["false", /\bfalse\b/i],
  "OrigamiNumberField.readonly": ["false", /\bfalse\b/i],
  "OrigamiOtpField.value": ['""', /`""`/],
  "OrigamiOtpField.length": ["6", /\b6\b/],
  "OrigamiOtpField.mask": ["false", /\bfalse\b/i],
  "OrigamiOtpField.disabled": ["false", /\bfalse\b/i],
  "OrigamiOtpField.readonly": ["false", /\bfalse\b/i],
  "OrigamiFileField.value": ["null", /\bnull\b/i],
  "OrigamiFileField.disabled": ["false", /\bfalse\b/i],
  "OrigamiProgress.value": ["null", /\bnull\b/i],
  "OrigamiProgress.max": ["100", /\b100\b/],
  "OrigamiProgress.valueText": ["null", /\bnull\b/i],
  "OrigamiAvatarImage.src": ["null", /\bnull\b/i],
  "OrigamiScrollArea.hideDelay": ["600", /\b600\b/],
  "OrigamiMeter.value": ["required", /required/i],
  "OrigamiMeter.min": ["0", /\b0\b/],
  "OrigamiMeter.max": ["100", /\b100\b/],
  "OrigamiMeter.valueText": ["null", /\bnull\b/i],
  "OrigamiPagination.page": ["1", /\b1\b/],
  "OrigamiPagination.total": ["required", /required/i],
  "OrigamiPagination.pageSize": ["required", /required/i],
  "OrigamiPagination.siblings": ["1", /\b1\b/],
  "OrigamiPagination.boundaries": ["1", /\b1\b/],
  "OrigamiPaginationItem.page": ["required", /required/i],
  "OrigamiPaginationLink.page": ["required", /required/i],
  "OrigamiTocLink.heading": ["required", /required/i],
  "OrigamiSort.sort": ["null", /\bnull\b/i],
  "OrigamiSort.start": ['"ascending"', /`"ascending"`/],
  "OrigamiSort.clearable": ["false", /\bfalse\b/i],
  "OrigamiSort.disabled": ["false", /\bfalse\b/i],
  "OrigamiSortHeader.column": ["required", /required/i],
  "OrigamiPasswordField.visible": ["false", /\bfalse\b/i],
  "OrigamiPasswordField.disabled": ["false", /\bfalse\b/i],
  "OrigamiRating.value": ["null", /\bnull\b/i],
  "OrigamiRating.disabled": ["false", /\bfalse\b/i],
  "OrigamiRating.clearable": ["false", /\bfalse\b/i],
  "OrigamiRatingItem.value": ["required", /required/i],
  "OrigamiColorPicker.value": ["null", /\bnull\b/i],
  "OrigamiColorPicker.disabled": ["false", /\bfalse\b/i],
  "OrigamiColorSlider.value": ["null", /\bnull\b/i],
  "OrigamiColorSlider.disabled": ["false", /\bfalse\b/i],
  "OrigamiColorSlider.channel": ["required", /required/i],
  "OrigamiColorSlider.space": ["undefined", /\bundefined\b/i],
  "OrigamiColorSlider.orientation": ["horizontal", /\bhorizontal\b/i],
  "OrigamiColorSlider.valueText": ["undefined", /\bundefined\b/i],
  "OrigamiColorArea.value": ["null", /\bnull\b/i],
  "OrigamiColorArea.disabled": ["false", /\bfalse\b/i],
  "OrigamiColorArea.space": ['"hsb"', /`hsb`/],
  "OrigamiColorArea.valueText": ["undefined", /\bundefined\b/i],
  "OrigamiColorAreaSlider.axis": ["required", /required/i],
  "OrigamiColorField.value": ["null", /\bnull\b/i],
  "OrigamiColorField.disabled": ["false", /\bfalse\b/i],
  "OrigamiColorField.format": ['"hexa"', /`hexa`/],
  "OrigamiColorFieldInput.id": ["generated ID", /generat/i],
  "OrigamiColorSwatchGroup.value": ["null", /\bnull\b/i],
  "OrigamiColorSwatchGroup.disabled": ["false", /\bfalse\b/i],
  "OrigamiColorSwatchItem.color": ["required", /required/i],
  "OrigamiColorSwatchItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiColorSwatch.color": ["null", /\bnull\b/i],
  "OrigamiTreeSingle.value": ["null", /\bnull\b/i],
  "OrigamiTreeSingle.expanded": ["empty", /empty/i],
  "OrigamiTreeSingle.disabled": ["false", /\bfalse\b/i],
  "OrigamiTreeMultiple.value": ["empty", /empty/i],
  "OrigamiTreeMultiple.expanded": ["empty", /empty/i],
  "OrigamiTreeMultiple.disabled": ["false", /\bfalse\b/i],
  "OrigamiTreeItem.value": ["required", /required/i],
  "OrigamiTreeItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiTreeItem.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiTreeItem.label": ["null", /\bnull\b/i],
  "OrigamiTreeItem.hiding": ["hidden", /\bhidden\b/i],
  "OrigamiSplitter.layout": ["empty", /empty|\{\}/i],
  "OrigamiSplitter.orientation": ["horizontal", /\bhorizontal\b/i],
  "OrigamiSplitter.keyboardStep": ["5", /\b5\b/],
  "OrigamiSplitterPanel.id": ["generated ID", /generat|unique/i],
  "OrigamiSplitterPanel.value": ["undefined", /\bundefined\b/i],
  "OrigamiSplitterPanel.defaultSize": ["required", /required/i],
  "OrigamiSplitterPanel.min": ["0", /\b0\b/],
  "OrigamiSplitterPanel.max": ["100", /\b100\b/],
  "OrigamiSplitterPanel.collapsible": ["false", /\bfalse\b/i],
  "OrigamiSplitterPanel.collapsedSize": ["0", /\b0\b/],
  "OrigamiSplitterHandle.primary": ["before", /\bbefore\b/i],
  "OrigamiSplitterHandle.disabled": ["false", /\bfalse\b/i],
  "OrigamiReorderList.value": ["empty", /empty|\[\]/i],
  "OrigamiReorderList.disabled": ["false", /\bfalse\b/i],
  "OrigamiReorderList.messages": ["English messages", /English/i],
  "OrigamiReorderItem.value": ["required", /required/i],
  "OrigamiReorderItem.label": ["null", /\bnull\b/i],
  "OrigamiReorderItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiReorderMove.direction": ["required", /required/i],
  "OrigamiReorderInstructions.id": ["generated ID", /generat|unique/i],
  "OrigamiQueryField.query": ["empty string", /""|empty/i],
  "OrigamiQueryField.analysis": ["null", /\bnull\b/i],
  "OrigamiQueryField.disabled": ["false", /\bfalse\b/i],
  "OrigamiQueryFieldInput.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiQueryFieldContent.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiQueryFieldContent.side": ["block-end", /block-end/],
  "OrigamiQueryFieldContent.align": ["start", /\bstart\b/],
  "OrigamiQueryFieldContent.gap": ["0", /\b0\b/],
  "OrigamiQueryFieldSuggestion.suggestion": ["required", /required/i],
  "OrigamiQueryFieldSuggestion.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiQueryFieldMessage.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiQueryFieldErrors.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiStepper.value": ["null", /\bnull\b/i],
  "OrigamiStepper.linear": ["false", /\bfalse\b/i],
  "OrigamiStepper.disabled": ["false", /\bfalse\b/i],
  "OrigamiStepperStep.value": ["required", /required/i],
  "OrigamiStepperStep.field": ["undefined", /\bundefined\b/i],
  "OrigamiStepperStep.disabled": ["false", /\bfalse\b/i],
  "OrigamiStepperTrigger.value": ["required", /required/i],
  "OrigamiStepperTrigger.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiStepperTrigger.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiFieldset.field": ["undefined", /\bundefined\b/i],
  "OrigamiFieldsetLegend.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiFieldsetDescription.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiFieldsetError.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiCheckboxGroup.value": ["empty array", /empty|\[\]/i],
  "OrigamiCheckboxGroup.disabled": ["false", /\bfalse\b/i],
  "OrigamiCheckboxGroupItem.value": ["required", /required/i],
  "OrigamiCheckboxGroupItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiCheckboxGroupItem.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiCheckboxGroupItem.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiCheckboxGroupParent.disabled": ["false", /\bfalse\b/i],
  "OrigamiCheckboxGroupParent.focusableWhenDisabled": ["false", /\bfalse\b/i],
  "OrigamiCheckboxGroupParent.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiScrollAreaScrollbar.orientation": ["vertical", /"vertical"/],
  "OrigamiAutocomplete.value": ["empty string", /""|empty/i],
  "OrigamiAutocomplete.disabled": ["false", /\bfalse\b/i],
  "OrigamiAutocomplete.autoHighlight": ["false", /\bfalse\b/i],
  "OrigamiAutocompleteInput.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiAutocompleteContent.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiAutocompleteContent.side": ["block-end", /block-end/],
  "OrigamiAutocompleteContent.align": ["start", /\bstart\b/],
  "OrigamiAutocompleteContent.gap": ["0", /\b0\b/],
  "OrigamiAutocompleteList.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiAutocompleteItem.value": ["null", /\bnull\b/i],
  "OrigamiAutocompleteItem.disabled": ["false", /\bfalse\b/i],
  "OrigamiAutocompleteItem.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiCombobox.value": ["null", /\bnull\b/i],
  "OrigamiCombobox.query": ["empty string", /""|empty/i],
  "OrigamiCombobox.open": ["false", /\bfalse\b/i],
  "OrigamiCombobox.disabled": ["false", /\bfalse\b/i],
  "OrigamiComboboxInput.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiComboboxTrigger.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiComboboxContent.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiComboboxContent.side": ["block-end", /block-end/],
  "OrigamiComboboxContent.align": ["start", /\bstart\b/],
  "OrigamiComboboxContent.gap": ["0", /\b0\b/],
  "OrigamiComboboxOption.value": ["required", /required/i],
  "OrigamiComboboxOption.label": ["null", /\bnull\b/i],
  "OrigamiComboboxOption.disabled": ["false", /\bfalse\b/i],
  "OrigamiComboboxOption.id": ["opaque generated hosted ID", /generat/i],
  "OrigamiComboboxMultiple.value": ["empty array", /empty|\[\]/i],
  "OrigamiComboboxMultiple.query": ["empty string", /""|empty/i],
  "OrigamiComboboxMultiple.open": ["false", /\bfalse\b/i],
  "OrigamiComboboxMultiple.disabled": ["false", /\bfalse\b/i],
  "OrigamiComboboxChip.value": ["required", /required/i],
};
const subjects = [];
const failures = [];
const excludedExternalMembers = [];

for (const entrypoint of Object.keys(inventory)) {
  let key = ".";

  if (entrypoint) {
    key = `./${entrypoint}`;
  }

  const declaration = path.resolve(packageDirectory, manifest.exports[key].types);
  const program = ts.createProgram([declaration], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.Preserve,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(declaration);

  assert.ok(source);

  const moduleSymbol = checker.getSymbolAtLocation(source);

  assert.ok(moduleSymbol);

  for (let symbol of checker.getExportsOfModule(moduleSymbol)) {
    const exportedName = symbol.name;

    if (symbol.flags & ts.SymbolFlags.Alias) {
      symbol = checker.getAliasedSymbol(symbol);
    }

    const classDescription = ts.displayPartsToString(symbol.getDocumentationComment(checker));

    review(symbol, exportedName, classDescription);

    if (exportedName.startsWith("ɵ")) {
      continue;
    }

    if (
      symbol.flags &
      (ts.SymbolFlags.Class | ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias)
    ) {
      const declared = checker.getDeclaredTypeOfSymbol(symbol);

      for (const member of checker.getPropertiesOfType(declared)) {
        if (!consumerMember(member, exportedName)) {
          continue;
        }

        review(member, `${exportedName}.${member.name}`, classDescription);
      }
    }

    if (symbol.flags & ts.SymbolFlags.Class) {
      const location = symbol.valueDeclaration ?? symbol.declarations?.[0];

      assert.ok(location);

      const constructorType = checker.getTypeOfSymbolAtLocation(symbol, location);

      for (const member of checker.getPropertiesOfType(constructorType)) {
        if (member.name === "prototype" || !consumerMember(member, exportedName)) {
          continue;
        }

        review(member, `${exportedName}.${member.name}`, classDescription);
      }
    }
  }

  function consumerMember(member, exportedName) {
    const declarations = member.declarations ?? [];
    const packageDeclarations = declarations.filter((node) => {
      const filename = path.relative(packageDirectory, node.getSourceFile().fileName);

      return (
        filename !== ".." && !filename.startsWith(`..${path.sep}`) && !path.isAbsolute(filename)
      );
    });

    // getPropertiesOfType uses apparent types: literal-string aliases inherit String's
    // lib.es*.d.ts methods. Those are not authored library API/TSDoc subjects. Retain
    // local/inherited packaged declarations and record all external exclusions explicitly.
    if (declarations.length > 0 && packageDeclarations.length === 0) {
      excludedExternalMembers.push({
        entrypoint: key,
        name: `${exportedName}.${member.name}`,
        declarations: declarations.map((node) => node.getSourceFile().fileName),
      });

      return false;
    }

    if (
      ["ɵfac", "ɵdir", "ɵprov", "ɵcmp", "ɵpipe", "ɵmod", "ɵinj"].includes(member.name) ||
      member.name.startsWith("#")
    ) {
      return false;
    }

    for (const node of member.declarations ?? []) {
      const modifiers = ts.getCombinedModifierFlags(node);

      if (modifiers & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) {
        return false;
      }
    }

    return true;
  }

  function review(symbol, name, context) {
    const declarations = symbol.declarations ?? [];
    const description = ts.displayPartsToString(symbol.getDocumentationComment(checker));
    const tags = symbol
      .getJsDocTags(checker)
      .map((tag) => ({ name: tag.name, text: ts.displayPartsToString(tag.text) }));
    const packagedComments = [];

    for (const node of declarations) {
      for (const comment of ts.getJSDocCommentsAndTags(node).filter(ts.isJSDoc)) {
        packagedComments.push(comment.getText(node.getSourceFile()));
      }
    }

    const authoredMatches = [];

    for (const comment of packagedComments) {
      for (const candidate of authoredComments) {
        if (normalize(candidate.text) === normalize(comment)) {
          authoredMatches.push(candidate);
        }
      }
    }

    const semanticText = `${context} ${description} ${tags.map((tag) => tag.text).join(" ")}`;
    const internal =
      name.startsWith("ɵ") ||
      symbol.name.startsWith("ɵ") ||
      tags.some((tag) => tag.name === "internal");
    let meaningfulDescription = description;

    // TypeScript puts prose following @internal into the tag's text, not the symbol's
    // description. Preserve both raw fields; meaningful retained internal prose still
    // needs authored provenance and @internal, and never becomes supported authoring API.
    if (internal && !meaningfulDescription.trim()) {
      meaningfulDescription = tags
        .filter((tag) => tag.name === "internal")
        .map((tag) => tag.text)
        .join("\n");
    }

    const issues = [];

    if (!meaningfulDescription.trim()) {
      issues.push("Missing meaningful description (including inherited documentation)");
    }

    if (
      meaningfulDescription.trim() === symbol.name ||
      meaningfulDescription.trim() === `${symbol.name}.`
    ) {
      issues.push("Description merely repeats the declaration name");
    }

    if (packagedComments.length > 0 && authoredMatches.length === 0) {
      issues.push("Packaged TSDoc is not traceable to authored TSDoc");
    }

    if (internal && !tags.some((tag) => tag.name === "internal")) {
      issues.push("Compiler-required declaration/member is not documented @internal");
    }

    if (internal && (packagedComments.length === 0 || authoredMatches.length === 0)) {
      issues.push(
        "Internal declaration/member comments are missing, stripped or not retained from authored source",
      );
    }

    const facets = [];

    // Optional `--audit`: regex probes for frozen defaults/facets. They cannot certify prose
    // (the D1 semantic review does), so they stay out of the normal inventory/retention gate.
    if (audit) {
      const defaultPolicy = directiveDefaults[name];

      if (defaultPolicy) {
        facets.push([`frozen directive default: ${defaultPolicy[0]}`, defaultPolicy[1]]);
      }

      if (name === "injectDeferred") {
        facets.push([
          "capture-time nearest injection and deferred resolution",
          /captur|defer/i,
          /inject/i,
          /later|resolv/i,
        ]);
      }

      if (name === "injectUniqueId") {
        facets.push(["application-local uniqueness", /unique/i, /application/i]);
        facets.push([
          "the browser reuses the host's rendered id while hydrating",
          /browser/i,
          /rendered/i,
          /\bid\b/i,
          /host/i,
          /hydrat/i,
        ]);
        facets.push(["server allocations carry the s prefix", /server/i, /og-<key>-s<n>/]);
        facets.push(["keys are validated", /key/i, /\/\^\[a-z\]\[a-z0-9-\]\*\$\//, /TypeError/]);
      }

      if (name === "injectUniqueValue") {
        facets.push(["application-local uniqueness", /unique/i, /application.local/i]);
        facets.push([
          "never rendered, and not guaranteed to match across hydration",
          /never rendered/i,
          /isn't guaranteed to match|not guaranteed to match/i,
          /hydrat/i,
        ]);
        facets.push(["keys are validated", /key/i, /\/\^\[a-z\]\[a-z0-9-\]\*\$\//, /TypeError/]);
      }

      if (name.includes("State.")) {
        facets.push(["readonly observation ownership", /readonly|read.only|observ/i]);
      }

      if (name.endsWith("provideExisting") || name.endsWith("provideFactory")) {
        facets.push([
          "Options substitution and provider usage",
          /option|configur/i,
          /provid|factor|alias/i,
        ]);
      }

      if (name === "OrigamiPopoverContent.gap" || name === "OrigamiPopoverContentOptions.gap") {
        facets.push([
          "finite nonnegative CSS-pixel gap",
          /finite/i,
          /non.?negative|zero or greater/i,
          /pixel|\bpx\b/i,
        ]);
      }

      if (name === "OrigamiPopoverContentState.open") {
        facets.push(["retention differs from requested intent", /retain|presence|exit|closing/i]);
      }

      if (name === "OrigamiPopoverState.open") {
        facets.push([
          "requested intent differs from retention/native presentation",
          /request|intent|desired/i,
        ]);
      }

      if (name === "OrigamiCollapsibleHiding") {
        facets.push([
          "ordinary-hidden progressive browser degradation",
          /until.found/i,
          /support|browser|progress/i,
          /hidden/i,
        ]);
      }
    }

    for (const [facet, ...expressions] of facets) {
      if (!expressions.every((expression) => expression.test(semanticText))) {
        issues.push(`Missing semantic facet: ${facet}`);
      }
    }

    const record = {
      entrypoint: key,
      name,
      supportedAuthoring: !internal,
      description,
      meaningfulDescription,
      tags,
      context,
      declarations: declarations.map((node) => ({
        path: node.getSourceFile().fileName,
        start: node.pos,
      })),
      packagedComments,
      authoredMatches,
      auditedFacets: facets.map((facet) => facet[0]),
      issues,
    };

    subjects.push(record);

    if (issues.length > 0) {
      failures.push({ name, issues });
    }
  }
}

assert.ok(subjects.length > 0, "An empty seed cannot pass the public documentation inventory");
await mkdir(".acceptance-evidence", { recursive: true });
await writeFile(
  ".acceptance-evidence/public-tsdoc-inventory.json",
  JSON.stringify(
    {
      authored: authored.map(({ filename, sha256 }) => ({ filename, sha256 })),
      subjects,
      failures,
      excludedExternalMembers,
      facetAudit: audit,
      semanticReview:
        "Parent must review every recorded subject against the frozen defaults, ownership, composition, lifecycle/errors, hydration, browser limits and examples. Automated presence/facet checks alone cannot certify meaningful prose.",
      excluded:
        "Compiler-generated static metadata (ɵfac/ɵdir/ɵprov/ɵcmp/ɵpipe/ɵmod/ɵinj), private/protected members, members of compiler-only ɵ exports, and explicitly inventoried external apparent-type members (for example TypeScript String methods) are excluded. Compiler-required exported declarations and authored @internal members such as OrigamiToggleGroupSingleOptions.ɵprovideRoot and SSR lifecycle hooks are included for meaningful retained-comment/provenance/@internal checks, but excluded from supported authoring API. Internal prose may occur in TypeScript's @internal tag text; raw description/tags and meaningfulDescription are all retained.",
    },
    null,
    2,
  ),
);
assert.equal(failures.length, 0, JSON.stringify(failures, null, 2));

let checked = "subject inventory and authored TSDoc retention";

if (audit) {
  checked += " plus semantic facet audit";
}

console.log(
  `D1 machine check (${subjects.length} subjects): ${checked} passed; the whole-subject semantic review remains a release task.`,
);
