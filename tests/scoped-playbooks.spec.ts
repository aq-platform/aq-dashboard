import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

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
