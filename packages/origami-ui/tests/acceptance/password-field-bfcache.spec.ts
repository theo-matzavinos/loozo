import { test, expect } from "./contract-test.js";
import type { Locator, Page } from "playwright/test";
import { attachFile, fixture } from "./observation.js";

// Password field (section 46, PW9): a real back/forward cache restore. Playwright's Chromium
// disables the cache by default; this file's worker launches the bundled full Chromium with the
// cache kept, as prototype 1 did. Firefox and WebKit load a fresh document on Back here.
test.use({
  launchOptions: [
    async ({ browserName, launchOptions }, use) => {
      if (browserName !== "chromium") {
        await use(launchOptions);

        return;
      }

      await use({
        ...launchOptions,
        channel: "chromium",
        ignoreDefaultArgs: ["--disable-back-forward-cache"],
      });
    },
    { scope: "worker" },
  ],
});

function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

async function inputType(page: Page, testId: string): Promise<string> {
  return out(page, testId).evaluate((element: HTMLInputElement) => element.type);
}

/** The login unit's visibility everywhere Origami shows it. */
async function shown(page: Page, visible: boolean): Promise<void> {
  await expect.poll(() => inputType(page, "login-input")).toBe(visible ? "text" : "password");
  await expect(out(page, "login-toggle")).toHaveAttribute("aria-pressed", String(visible));

  for (const part of ["login-root", "login-input", "login-toggle"]) {
    if (visible) {
      await expect(out(page, part)).toHaveAttribute("data-visible", "");
    } else {
      await expect(out(page, part)).not.toHaveAttribute("data-visible", /.*/);
    }
  }
}

test("PW9 a revealed password comes back hidden from the back/forward cache while a falsifying plain input comes back as it was left", async ({
  page,
  browserName,
  runtimeErrors,
}, info) => {
  if (browserName === "chromium" && info.project.metadata.runtime === "development") {
    // The development server's live-reload socket closes when the page enters the cache.
    runtimeErrors.expectExactly([
      {
        description: "the development server's socket closed by the back/forward cache",
        matches: (record) => record.text.includes("Page entered Back-Forward Cache"),
      },
    ]);
  }

  await fixture(page, "password-field", info);
  await out(page, "login-toggle").click();
  await shown(page, true);
  await page.evaluate(() => {
    const control = document.createElement("input");

    control.type = "text";
    control.setAttribute("data-testid", "bfcache-control");
    document.body.append(control);
    const record = window as unknown as { restored?: boolean; restoredType?: string };

    record.restored = false;
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) {
        record.restored = true;
        // The type at the restore, before Angular renders again.
        record.restoredType = document.querySelector<HTMLInputElement>(
          '[data-testid="login-input"]',
        )!.type;
      }
    });
  });
  // Leave only once nothing is loading: a module request cut by the navigation fails in WebKit.
  await page.waitForLoadState("networkidle");
  await page.goto("/password-field-block");
  // And leave the other page only once it has loaded its lazy route, for the same reason.
  await expect(out(page, "split-toggle-root")).toHaveCount(1);
  await page.waitForLoadState("networkidle");
  // A cached page fires no `load` on restore.
  await page.goBack({ waitUntil: "commit" });
  await expect.poll(() => page.evaluate(() => document.readyState)).toBe("complete");

  const restored = await page.evaluate(
    () => (window as unknown as { restored?: boolean }).restored === true,
  );

  await attachFile(info, "bfcache-restored", String(restored), "text/plain");

  if (browserName !== "chromium") {
    // A fresh document: the password renders hidden from the server.
    expect(restored).toBe(false);
    await expect(out(page, "login-input")).toHaveAttribute("type", "password");

    return;
  }

  expect(restored).toBe(true);
  // The falsifier: a plain input left as text comes back as text, so this is the cached page.
  expect(await inputType(page, "bfcache-control")).toBe("text");
  expect(
    await page.evaluate(() => (window as unknown as { restoredType?: string }).restoredType),
  ).toBe("password");
  await shown(page, false);
  await expect(out(page, "login-visible")).toHaveText("false");
});
