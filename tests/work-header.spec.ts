import { expect, test } from "@playwright/test";

const scope = "scope=project:00000000-0000-0000-0000-000000000001";

for (const width of [1440, 1200, 1199, 1024, 768, 390, 320]) {
  test(`Work header keeps its controls and fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/work?${scope}`);
    const header = page.locator("[data-work-header]");
    const tracks = page.getByRole("region", { name: "Scrollable dependency tracks" });
    await expect(tracks).toBeVisible({ timeout: 15_000 });
    await expect(header.getByRole("heading", { name: "Work", exact: true })).toBeVisible();
    for (const name of ["Gantt", "List", "Create task"]) {
      await expect(header.getByRole("button", { name, exact: true })).toBeVisible();
    }
    await expect(header.getByRole("link", { name: "Label progress", exact: true })).toBeVisible();
    await expect(header.getByRole("button", { name: /Open supervisor/ })).toBeVisible();
    await expect(header.getByRole("searchbox", { name: "Search tasks" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Refresh tracks" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const height = (await header.boundingBox())!.height;
    expect(height).toBeLessThanOrEqual(width >= 1200 ? 50 : width >= 390 ? 160 : 220);
    if (width === 1440 || width === 390) {
      const views = (await header.getByRole("navigation", { name: "Work view" }).boundingBox())!;
      const labels = (await header.getByRole("link", { name: "Label progress" }).boundingBox())!;
      expect(Math.abs(views.y + views.height / 2 - labels.y - labels.height / 2)).toBeLessThan(4);
    }
    await header.getByRole("button", { name: "List", exact: true }).click();
    await expect(page.getByRole("list", { name: "Tasks" })).toBeVisible();
    await expect(header.getByRole("group", { name: "Task state", exact: true })).toBeVisible();
    await expect(header.getByRole("searchbox", { name: "Search tasks" })).toBeVisible();
    await expect(header.getByRole("link", { name: "Label progress", exact: true })).toBeVisible();
    await expect(header.getByRole("button", { name: "Create task", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Refresh tracks" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
