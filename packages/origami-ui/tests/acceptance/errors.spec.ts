import { test, expect } from "./contract-test.js";
import { bootstrapHeld, stopRetentionObservation } from "./observation.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

for (const [variant, caseId, message] of [
  ["trigger", "L2 O3", "Collapsible supports only one mounted trigger."],
  ["panel", "L2 O3", "Collapsible supports only one mounted panel."],
  ["popover-trigger", "V1", "Popover supports only one mounted trigger."],
  ["popover-anchor", "V1", "Popover supports only one mounted anchor."],
  ["popover-content", "V1", "Popover supports only one mounted content."],
  ["negative-gap", "V3", "Popover gap must be finite and nonnegative (CSS pixels)."],
  ["nan-gap", "V3", "Popover gap must be finite and nonnegative (CSS pixels)."],
  ["infinite-gap", "V3", "Popover gap must be finite and nonnegative (CSS pixels)."],
  ["tooltip-trigger", "N1", "Tooltip supports only one mounted trigger."],
  ["tooltip-content", "N1", "Tooltip supports only one mounted content."],
  ["tooltip-negative-gap", "N10", "Tooltip gap must be finite and nonnegative (CSS pixels)."],
  ["tooltip-nan-gap", "N10", "Tooltip gap must be finite and nonnegative (CSS pixels)."],
  ["calendar-heading", "CA20", "Calendar supports only one mounted Heading."],
  [
    "calendar-cell-level",
    "CA42",
    'ogCalendarCell: the days view requires a YYYY-MM-DD date from 0001 to 9999; got "2026-10". The cell is inert.',
  ],
  ["date-field-input", "DF16", "Date field supports only one mounted Input."],
  ["number-field-input", "NF13", "Number field supports only one mounted Input."],
  [
    "combobox-chips-single",
    "CB41",
    "ogComboboxChips requires an ogComboboxMultiple root, not an ogCombobox.",
  ],
  ["combobox-chips", "CB41", "Combobox supports only one mounted Chips."],
  ["otp-field-input", "OT13", "OTP field supports only one mounted Input."],
  ["file-field-input", "FF8", "File field supports only one mounted Input."],
  ["avatar-image", "AV12", "Avatar supports only one mounted Image."],
  // No closing backtick: a development bundle can number the class, as in `TabsContext2`.
  ["orphan-tabs-indicator", "SI7", "NG0201: No provider found for `TabsContext"],
  ["orphan-toggle-group-indicator", "SI7", "NG0201: No provider found for `ToggleGroupContext"],
  ["orphan-radio-group-indicator", "SI7", "NG0201: No provider found for `RadioGroupContext"],
  ["scroll-area-viewport", "SA13", "ScrollArea supports only one mounted Viewport."],
  ["scroll-area-content", "SA13", "ScrollArea supports only one mounted Content."],
  ["scroll-area-vertical", "SA13", "ScrollArea supports only one vertical Scrollbar."],
  ["scroll-area-horizontal", "SA13", "ScrollArea supports only one horizontal Scrollbar."],
  ["scroll-area-thumb", "SA13", "ScrollArea supports only one Thumb per Scrollbar."],
  ["carousel-viewport", "CR27", "Carousel supports only one mounted Viewport."],
] as const) {
  test(`${caseId}: ${variant} fails clearly, not via missing imports or arbitrary hydration errors`, async ({
    page,
    issues,
    drainIssues,
    runtimeErrors,
  }, info) => {
    const release = await bootstrapHeld(page, "/errors", info);

    release();
    await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
    // The fixture's own listeners are live only once it has rendered on the client.
    await expect(page.locator("acceptance-error-fixture")).toHaveAttribute(
      "data-client-render-seen",
      "true",
    );
    await stopRetentionObservation(page);
    await drainIssues();
    expect(issues).toEqual([]);
    await page.getByTestId("error-case").selectOption(variant);
    await expect(page.getByTestId("error-case")).toHaveValue(variant);
    await drainIssues();
    expect(issues).toEqual([]);
    await page.getByTestId("mount-error").click();

    // Production strips Angular's own message to its bare code; custom errors keep theirs.
    const isBareCode =
      info.project.metadata.runtime === "production" && message.startsWith("NG0201:");

    // The final drain fails on any other record.
    runtimeErrors.expectExactly([
      {
        description: `one ${variant} error`,
        // Firefox's console text is only "ERROR Error": the message is in the arguments.
        matches: (record) =>
          record.source === "console" &&
          (record.arguments ?? []).some(
            (argument) =>
              isRecord(argument) &&
              argument.type === "[object Error]" &&
              typeof argument.message === "string" &&
              (isBareCode ? argument.message === "NG0201" : argument.message.includes(message)),
          ),
      },
    ]);
    await expect
      .poll(async () => {
        await drainIssues();

        return runtimeErrors.records.length;
      })
      .toBe(1);

    if (variant === "calendar-cell-level") {
      // The month cell in the days view is inert; the day beside it isn't.
      const inert = page.getByTestId("error-calendar-cell");

      await expect(inert).toHaveAttribute("aria-disabled", "true");
      await expect(inert).not.toHaveAttribute("tabindex", /.*/);
      await expect(inert).not.toHaveAttribute("aria-label", /.*/);
      await expect(inert).not.toHaveAttribute("aria-current", /.*/);
      await expect(page.getByTestId("error-calendar-day")).toHaveAttribute(
        "aria-label",
        "Tuesday, October 27, 2026",
      );
      await expect(page.getByTestId("error-calendar-day")).toHaveAttribute("tabindex", "0");
    }
  });
}
