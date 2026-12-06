import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) {
  test(`exact Results checkpoint fallback at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/results");
    const first = page.getByRole("list", { name: "Results feed" }).getByRole("article", { name: /^Result / }).first();
    await first.getByText("Result context and evidence").click();
    await first.getByRole("link", { name: "Exact revision" }).click();
    const card = page.getByRole("list", { name: "Results feed" }).getByRole("article", { name: /^Result / });
    await expect(card.getByText(/This revision has no verified question link/)).toBeVisible();
    await expect(card.getByRole("button", { name: "Send answer" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await page.screenshot({ path: `/tmp/aq-checkpoint-${width}.png`, fullPage: true });
    await card.getByRole("link", { name: "Decisions", exact: true }).click();
    await expect(page).toHaveURL(/\/decisions\?scope=project%3A/);
    await expect(page.getByRole("heading", { name: "Decisions", exact: true })).toBeVisible();
  });
}
