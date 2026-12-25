import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
for (const width of [1440, 390, 320]) {
  test(`Providers settings fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/settings?tab=providers");
    await expect(page.getByRole("region", { name: "Providers", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove Claude", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations.map(v => v.id)).toEqual([]);
  });
}
test("remove and add persist through the page Save and reload", async ({ page }) => {
  await page.goto("/settings?tab=providers");
  await page.getByRole("button", { name: "Remove Codex", exact: true }).click();
  await expect(page.getByText("Removal pending", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status", { name: "Settings save status", exact: true })).toHaveText("Saved.");
  await page.reload();
  await expect(page.getByRole("button", { name: "Remove Codex", exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Provider to add", exact: true }).selectOption("openai");
  await page.getByRole("button", { name: "Add provider", exact: true }).click();
  await page.getByRole("tab", { name: "Display", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status", { name: "Settings save status", exact: true })).toHaveText("Saved.");
  await page.reload();
  await page.getByRole("tab", { name: "Providers", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove Codex", exact: true })).toBeVisible();
});
test("provider changes warn on navigation and reload", async ({ page }) => {
  await page.goto("/settings?tab=providers");
  const save = page.getByRole("button", { name: "Save", exact: true });
  const age = page.getByRole("spinbutton", { name: "Codex login age limit (days)" });
  // Like the click below, wait for first render without the shorter expect timeout.
  await save.waitFor();
  await expect(save).toBeDisabled();
  // Record whether the reload guard is armed at the DOM mutation that first
  // shows the edit: a user who can see an unsaved edit must not lose it to a
  // reload. Dispatching the event probes the app guard without opening a dialog.
  await page.evaluate(() => {
    const armed = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const probe = window as unknown as { guardWhenShown?: boolean };
    const observer = new MutationObserver(() => {
      if (!document.body.textContent?.includes("Removal pending")) return;
      probe.guardWhenShown = armed(); observer.disconnect();
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.getByRole("button", { name: "Remove Codex", exact: true }).click();
  await expect(page.getByText("Removal pending", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { guardWhenShown?: boolean }).guardWhenShown)).toBe(true);
  await age.fill("14");
  await expect(save).toBeEnabled();
  // Separate an armed app guard from Chromium's sticky user activation.
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  expect(await page.evaluate(() => navigator.userActivation.hasBeenActive)).toBe(true);
  const documentStarted = await page.evaluate(() => performance.timeOrigin);
  const beforeUnload = page.waitForEvent("dialog");
  // A dismissed reload never reaches load, so avoid page.reload and its short
  // timeout. Chromium runs beforeunload inside location.reload(): the call
  // returns only once the dialog is handled, so await it after dismissing.
  const reload = page.evaluate(() => window.location.reload());
  const dialog = await beforeUnload;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await reload;
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStarted);
  await expect(page.getByText("Removal pending", { exact: true })).toBeVisible();
  await expect(age).toHaveValue("14");
  await expect(save).toBeEnabled();
  await page.getByRole("tab", { name: "Display", exact: true }).click();
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  const warning = page.getByRole("alertdialog", { name: "Leave Settings with unsaved changes?" });
  await expect(warning).toBeVisible(); await warning.getByRole("button", { name: "Stay in Settings" }).click();
  await page.getByRole("tab", { name: "Providers", exact: true }).click();
  await expect(page.getByText("Removal pending", { exact: true })).toBeVisible();
  await expect(age).toHaveValue("14");
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await warning.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(/\/overview/);
});

test("saving provider edits clears reload and navigation warnings", async ({ page }) => {
  await page.goto("/settings?tab=providers");
  await page.getByRole("button", { name: "Remove Codex", exact: true }).click();
  const age = page.getByRole("spinbutton", { name: "Codex login age limit (days)" });
  await age.fill("14");
  await expect(page.getByText("Removal pending", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status", { name: "Settings save status", exact: true })).toHaveText("Saved.");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await expect.poll(() => page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  const dialogs: string[] = [];
  page.on("dialog", async dialog => { dialogs.push(dialog.type()); await dialog.dismiss(); });
  await page.reload();
  await age.waitFor();
  await expect(age).toHaveValue("14");
  await expect(page.getByRole("button", { name: "Remove Codex", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  expect(dialogs).toEqual([]);
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page).toHaveURL(/\/overview/);
  await expect(page.getByRole("alertdialog", { name: "Leave Settings with unsaved changes?" })).toHaveCount(0);
});

test("one Save includes both Intelligence and provider edits", async ({ page }) => {
  await page.goto("/settings?tab=intelligence");
  await page.getByRole("button", { name: "Edit Fixture standard, low" }).click();
  await page.getByRole("region", { name: "Edit Fixture standard, low" }).getByLabel("Reasoning of candidate 1").selectOption("medium");
  await page.getByRole("tab", { name: "Providers", exact: true }).click();
  await page.getByRole("button", { name: "Remove Codex", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status", { name: "Settings save status", exact: true })).toHaveText("Saved.");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole("button", { name: "Remove Codex", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Intelligence", exact: true }).click();
  await expect(page.getByRole("row", { name: "Fixture standard, low" })).toContainText("fixture-provider · fixture-model · medium · opencode");
});

test("Google is addable before setup", async ({ page }) => {
  await page.goto("/settings?tab=providers");
  const add = page.getByRole("combobox", { name: "Provider to add", exact: true });
  await expect(add.getByRole("option", { name: "Antigravity", exact: true })).toHaveCount(1);
  const list = page.getByRole("list", { name: "Added providers" });
  await expect(list.getByText("Accounts · Fixture team", { exact: true })).toBeAttached();
  await expect(list.getByText("Accounts · Fixture team", { exact: true })).not.toBeVisible();
  await add.selectOption("google"); await page.getByRole("button", { name: "Add provider", exact: true }).click();
  await expect(list.getByText("Setup required", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Remove Fixture provider", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status", { name: "Settings save status", exact: true })).toHaveText("Saved.");
});
