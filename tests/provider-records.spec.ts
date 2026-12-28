import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.skip(process.env.VITE_PROVIDER_RECORDS !== "true", "Provider records is a build-time opt-in");
for (const width of [1440, 390, 320]) {
  test(`provider records layout, controls and WCAG A/AA at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/settings?tab=providers&scenario=provider-records");
    const table = page.getByRole("table", { name: "Provider records" });
    await table.waitFor();
    await expect(table).toBeVisible();
    await expect(table.getByText(/Pending · awaiting report/).first()).toBeVisible();
    await expect(table.getByText(/Fixture: catalog versions disagree/)).toBeVisible();
    await expect(table.getByText("Not needed")).toBeVisible();
    await expect(table.getByRole("row").filter({ has: page.getByRole("button", { name: /Fixture Claude account$/ }) }).getByRole("cell", { name: /Sign-in verified\b/ })).toBeVisible();
    await expect(table.getByRole("row").filter({ has: page.getByRole("button", { name: /Fixture Codex account$/ }) }).getByRole("cell", { name: /Needs import\b/ })).toBeVisible();
    await expect(table.getByRole("row").filter({ has: page.getByRole("button", { name: /Fixture Google account$/ }) }).getByRole("cell", { name: /Sign-in unverified\b/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations.map(v => `${v.id}: ${v.description}`)).toEqual([]);
    await page.screenshot({ path: `/tmp/aq-provider-records-${width}.png`, fullPage: true });
    await page.screenshot({ path: `/tmp/aq-provider-records-viewport-${width}.png` });
    await page.getByRole("button", { name: "Add provider", exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Provider", exact: true })).toBeFocused();
    await page.getByRole("combobox", { name: "Provider", exact: true }).selectOption("4");
    await page.getByRole("textbox", { name: "Account reference" }).fill("Fixture local addition");
    await page.getByRole("checkbox").first().check();
    await expect(page.getByRole("spinbutton", { name: "Port", exact: true })).toHaveValue("11434");
    expect(await page.locator('input[type="file"]').count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations.map(v => v.id)).toEqual([]);
    await page.screenshot({ path: `/tmp/aq-provider-records-form-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Stage provider", exact: true }).click();
    await expect(page.getByText(/Addition pending: Ollama/)).toBeVisible();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("link", { name: "Add its models in Intelligence" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  });
}
test("provider record removal preserves leave and reload guards across Settings tabs", async ({ page }) => {
  await page.goto("/settings?tab=providers&scenario=provider-records");
  await page.getByRole("button", { name: "Remove Google Fixture Google account", exact: true }).click();
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  await page.getByRole("tab", { name: "Display", exact: true }).click();
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  const warning = page.getByRole("alertdialog", { name: "Leave Settings with unsaved changes?" });
  await expect(warning).toBeVisible(); await warning.getByRole("button", { name: "Stay in Settings" }).click();
  await page.getByRole("tab", { name: "Providers", exact: true }).click();
  await expect(page.getByText("Removal pending", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Remove Google Fixture Google account", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
});
