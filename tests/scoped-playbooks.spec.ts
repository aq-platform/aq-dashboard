import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.skip(process.env.VITE_SCOPED_PLAYBOOKS !== "true", "Scoped playbooks build flag is off");
for (const width of [1440, 390, 320]) {
  test(`scoped workflow reflows and meets WCAG A/AA at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/playbooks?playbook=recovery");
    const first = page.getByRole("button", { name: "join First join" });
    await expect(first).toBeVisible();
    await expect(page.locator("svg text").filter({ hasText: "Recovery attempts" })).toBeVisible();
    for (const label of ["Calls", "Reacts to", "Takes", "Ends with", "Called by"]) await expect(page.locator("dt").getByText(label, { exact: true })).toBeVisible();
    await first.click();
    await expect(page.getByRole("region", { name: "Step details" })).toContainText("join-one");
    await page.getByRole("button", { name: "join Second join" }).click();
    await expect(page.getByRole("region", { name: "Step details" })).toContainText("join-two");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations).toEqual([]);
    await page.screenshot({ path: `/tmp/scoped-playbooks-${width}.png`, fullPage: true });
    if (width < 1200) await page.getByRole("link", { name: "All playbooks" }).click();
    await page.getByRole("treeitem", { name: "Review child, Needs an answer, 2 differing cases" }).locator("strong").click();
    await expect(page.getByRole("button", { name: "return Child result" })).toBeVisible();
    await expect(first).toHaveCount(0);
    await expect(page).toHaveURL(/playbook=review/);
    await page.reload();
    await expect(page.getByRole("button", { name: "return Child result" })).toBeVisible();
    await page.goBack();
    if (width >= 1200) await expect(first).toBeVisible();
    else await expect(page.getByRole("tree")).toBeVisible();
  });
}

test("keyboard tree and one-project grouping", async ({ page }) => {
  await page.goto("/playbooks?scope=project:p1");
  const tree = page.getByRole("tree", { name: "Scoped playbooks" });
  const parent = tree.getByRole("treeitem", { name: "Project policy, Compiled" });
  await parent.focus();
  await page.keyboard.press("ArrowRight");
  const child = tree.getByRole("treeitem", { name: "Project child, Compiled, 1 differing cases" });
  await expect(child).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(parent).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(parent).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "return Child result" })).toBeVisible();
  await expect(page).toHaveURL(/playbook=project-child/);
  await expect(tree.getByRole("treeitem", { name: "Server", exact: true })).toBeVisible();
  await expect(tree.getByText("Second project policy")).toHaveCount(0);
});
