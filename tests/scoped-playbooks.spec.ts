import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

<<<<<<< HEAD
// Run with VITE_SCOPED_PLAYBOOKS=true. Legacy builds keep their existing tests.
test.skip(process.env.VITE_SCOPED_PLAYBOOKS !== "true", "scoped_playbooks is off by default");
for (const width of [1440, 390, 320]) {
  test(`scoped inspector and values at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/playbooks");
    if (width < 1200) await page.getByRole("list", { name: "Current playbook definitions" }).getByRole("button", { name: /^Worker recovery/ }).click();
    const diagram = page.getByRole("region", { name: "Workflow diagram" });
    const inspector = page.getByRole("complementary", { name: "Step details" });
    for (const kind of ["invoke", "decide", "wait", "call", "join", "for_each", "return"]) {
      await diagram.locator(`.react-flow__node[data-id="${kind}"]`).press("Enter");
      await expect(inspector.getByRole("heading", { name: kind === "invoke" ? "Publish" : `Inspect ${kind}`, exact: true })).toBeVisible();
      await expect(inspector.locator("details")).toHaveCount(0);
      const audit = await new AxeBuilder({ page }).include('[aria-label="Step details"]').include('[aria-label="Values in this run"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(audit.violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
      if (kind === "call") await page.screenshot({ path: testInfo.outputPath("call.png"), fullPage: true });
    }
    const value = page.getByRole("region", { name: "Values in this run", exact: true }).getByRole("button", { name: "draft", exact: true });
    await value.press("Enter");
    await expect(value).toHaveAttribute("aria-pressed", "true");
    for (const id of ["invoke", "call", "join"]) await expect(diagram.locator(`.react-flow__node[data-id="${id}"] [data-value-related="true"]`)).toHaveCount(1);
  });
}
=======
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
>>>>>>> refs/remotes/central/main
