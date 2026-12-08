import { expect, test } from "@playwright/test";
import { AGENTS_HISTORY_ENABLED } from "../src/features/agents/historyFlag";

for (const width of [1440, 390]) {
  test(`Agents defaults to Swarm with reachable views at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/agents");
    await page.waitForURL(/\/agents\/swarm$/);
    const tabs = page.getByRole("navigation", { name: "Agents views" });
    await expect(tabs.getByRole("link")).toHaveText(AGENTS_HISTORY_ENABLED ? ["Swarm", "Terminals", "History"] : ["Swarm", "Terminals"]);
    await expect(tabs.getByRole("link", { name: "Swarm" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("region", { name: "Swarm tree", exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`agents-default-${width}.png`) });

    await tabs.getByRole("link", { name: "Terminals" }).click();
    await expect(page).toHaveURL(/\/agents\/terminals$/);
    await expect(tabs.getByRole("link", { name: "Terminals" })).toHaveAttribute("aria-current", "page");
    const rosterToggle = page.getByRole("button", { name: /^Agents [☰×]$/ });
    if (width === 390) await rosterToggle.click();
    await expect(page.getByRole("textbox", { name: "Search agents" })).toBeVisible();
    if (width === 390) await rosterToggle.click();
    if (AGENTS_HISTORY_ENABLED) {
      await tabs.getByRole("link", { name: "History" }).click();
      await expect(page).toHaveURL(/\/agents\/history$/);
      await expect(tabs.getByRole("link", { name: "History" })).toHaveAttribute("aria-current", "page");
    } else {
      await page.goto("/agents/history");
      await expect(page).toHaveURL(/\/agents\/swarm$/);
    }

    const nav = page.getByRole("navigation", { name: width === 1440 ? "Primary" : "Primary (compact)", exact: true });
    await nav.getByRole("link", { name: "Agents", exact: true }).click();
    await expect(page).toHaveURL(/\/agents\/swarm$/);
    await expect(tabs.getByRole("link", { name: "Swarm" })).toHaveAttribute("aria-current", "page");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  });
}
