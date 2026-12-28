import { expect, test } from "@playwright/test";

// Runs in both ordinary and scoped builds: neither the tree nor the current
// graph may depend on the settings/inspection contract flag.
for (const width of [1440, 390, 320]) {
  test(`library tree and current node renderer stay together at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/playbooks");
    const tree = page.getByRole("tree", { name: "Scoped playbooks" });
    await expect(tree).toBeVisible({ timeout: 30_000 });
    await expect(tree.getByRole("treeitem", { name: "Server", exact: true })).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: "p1", exact: true })).toBeVisible();
    await tree.getByRole("treeitem", { name: "Recovery Needs an answer", exact: true }).locator("strong").click();
    const diagram = page.getByRole("region", { name: "Workflow diagram" });
    const first = diagram.getByRole("button", { name: "Join Start First join", exact: true });
    await expect(first).toBeVisible();
    await expect(first).toHaveClass(/react-flow__node-step/);
    await expect(first.locator('[data-kind="join"]')).toHaveCSS("border-inline-start-width", "3px");
    await expect(first.locator('[data-kind="join"] > span > svg')).toHaveCount(1);
    for (const name of ["Zoom in", "Zoom out", "Fit view"]) await expect(diagram.getByRole("button", { name })).toBeVisible();
    for (const name of ["Workflow", "Description", "Compile", "Versions"]) await expect(page.getByRole("tab", { name, exact: true })).toBeVisible();
    for (const name of ["Calls", "Reacts to", "Takes", "Ends with", "Called by"]) await expect(page.locator("dt").getByText(name, { exact: true })).toBeVisible();
    await first.click();
    await expect(page.getByRole("complementary", { name: "Step details" })).toContainText("join-one");
    await page.getByRole("button", { name: "Close step details" }).click();
    await expect(page.getByRole("complementary", { name: "Step details" })).toHaveCount(0);
    await expect(first).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath("restored-library.png"), fullPage: true });
    await testInfo.attach(`restored-library-${width}`, { path: testInfo.outputPath("restored-library.png"), contentType: "image/png" });
    if (width < 1200) await page.getByRole("link", { name: "All playbooks", exact: true }).click();
    await tree.getByRole("treeitem", { name: "Review child Needs an answer · 2 differing cases", exact: true }).locator("strong").click();
    await expect(page).toHaveURL(/playbook=review/);
    await expect(diagram.getByRole("button", { name: "Finish Start Child result", exact: true })).toBeVisible();
    await page.reload();
    await expect(diagram.getByRole("button", { name: "Finish Start Child result", exact: true })).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}
