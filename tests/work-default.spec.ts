import { expect, test } from "@playwright/test";

const project = "00000000-0000-0000-0000-000000000001";
const scope = `scope=project:${project}`;

for (const width of [1440, 390]) {
  test(`Work defaults to Gantt from the route and navigation at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/work?${scope}`);
    const tracks = page.getByRole("region", { name: "Scrollable dependency tracks" });
    const views = page.getByRole("navigation", { name: "Work view" });
    await expect(views.getByRole("button")).toHaveText(["Gantt", "List"]);
    await expect(views.getByRole("button", { name: "Gantt", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(tracks).toBeVisible();
    if (process.env.WORK_DEFAULT_EVIDENCE) await page.screenshot({ path: testInfo.outputPath(`work-default-${width}.png`) });
    await views.getByRole("button", { name: "List", exact: true }).click();
    await expect(page.getByRole("list", { name: "Tasks" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("list", { name: "Tasks" })).toBeVisible();

    // An explicit List link survives reload, but does not become the nav default.
    const nav = page.getByRole("navigation", { name: width < 768 ? "Primary (compact)" : "Primary", exact: true });
    if (width < 768) await nav.getByRole("button", { name: /^More/ }).click();
    await nav.getByRole("link", { name: "Work", exact: true }).click();
    await expect(tracks).toBeVisible();
    await expect(views.getByRole("button", { name: "Gantt", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(tracks).toBeVisible();
  });
}

test("bare Work opens the All projects Gantt", async ({ page }) => {
  await page.goto("/work");
  await expect(page.getByRole("button", { name: "Gantt", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: "Scrollable dependency tracks" })).toBeVisible();
});
