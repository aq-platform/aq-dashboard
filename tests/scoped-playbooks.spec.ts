import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { scopedGraphFixture } from "../src/features/playbooks/scopedPlaybookFixtures";

test.skip(process.env.VITE_SCOPED_PLAYBOOKS !== "true", "Scoped playbooks build flag is off");
for (const width of [1440, 390, 320]) for (const kind of ["invoke", "decide", "wait", "call", "join", "for_each", "return"]) {
  test(`scoped inspector and values: ${kind} at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    // MSW intercepts fixture reads before Playwright's network routes.
    await page.addInitScript(graph => {
      const original = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href);
        if (url.pathname === "/api/playbooks/recovery/graph") return Response.json(graph);
        return original(input, init);
      };
    }, scopedGraphFixture);
    await page.goto("/playbooks?playbook=recovery");
    const diagram = page.getByRole("region", { name: "Workflow diagram" });
    const inspector = page.getByRole("complementary", { name: "Step details" });
    await diagram.getByRole("button", { name: `${kind} ${kind === "invoke" ? "Publish" : `Inspect ${kind}`}`, exact: true }).press("Enter");
    await expect(inspector.getByRole("heading", { name: kind === "invoke" ? "Publish" : `Inspect ${kind}`, exact: true })).toBeVisible();
    await expect(inspector.locator("details")).toHaveCount(0);
    const audit = await new AxeBuilder({ page }).include('[aria-label="Step details"]').include('[aria-label="Values in this run"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(audit.violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    if (kind !== "call") return;
    await page.screenshot({ path: testInfo.outputPath("call.png"), fullPage: true });
    await page.screenshot({ path: testInfo.outputPath("call-viewport.png") });
    const value = page.getByRole("region", { name: "Values in this run", exact: true }).getByRole("button", { name: "draft", exact: true });
    await value.press("Enter");
    await expect(value).toHaveAttribute("aria-pressed", "true");
    for (const id of ["invoke", "call", "join"]) await expect(diagram.locator(`[data-step-id="${id}"][data-value-related="true"]`)).toHaveCount(1);
  });
}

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

for (const width of [1440, 390]) {
  test(`compile feedback and saved versions reflow and meet WCAG A/AA at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/playbooks?playbook=recovery&playbookTab=compile");
    const compile = page.getByRole("tabpanel", { name: "Compile" });
    await expect(compile.getByRole("article")).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const axe = (panel: string) => new AxeBuilder({ page }).include(panel).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect((await axe("#scoped-panel-Compile")).violations).toEqual([]);
    await compile.getByRole("heading", { name: "Differences" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `/tmp/scoped-compile-${width}.png` });

    await page.getByRole("tab", { name: "Versions" }).click();
    const original = page.getByRole("listitem").filter({ hasText: "Fixture agent" });
    await original.getByRole("button", { name: /View version/ }).click();
    await expect(original.getByRole("button", { name: "return Return original receipt" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    expect((await axe("#scoped-panel-Versions")).violations).toEqual([]);
    await original.getByRole("button", { name: "Restore this version" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `/tmp/scoped-versions-${width}.png` });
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

for (const width of [1440, 390, 320]) {
  test(`description editing and dialogs are accessible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/playbooks?playbook=recovery&playbookTab=description");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Description Markdown").fill("# Updated recovery\n\nSave the requested changes.");
    await expect(page.getByLabel("Description Markdown")).toBeVisible();
    // The existing workflow checks above cover the D2 tree; this increment checks D5.
    const check = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      expect((await new AxeBuilder({ page }).exclude('[role="tree"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze()).violations).toEqual([]);
    };
    await check();
    await page.screenshot({ path: `/tmp/scoped-description-${width}.png`, fullPage: true });
    await page.getByRole("tab", { name: "Workflow", exact: true }).click();
    const warning = page.getByRole("alertdialog", { name: "Leave with unsaved changes?" });
    await expect(warning).toBeVisible();
    await check();
    await warning.getByRole("button", { name: "Stay", exact: true }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const prompt = page.getByRole("region", { name: "Compile saved changes" });
    await expect(prompt).toBeVisible();
    await check();
    await prompt.getByRole("button", { name: "Compile", exact: true }).click();
    await expect(prompt).toHaveCount(0);
    await page.getByRole("button", { name: "Delete playbook" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("list", { name: "Playbook assignments" }).getByRole("link")).toHaveCount(3);
    await check();
    await page.screenshot({ path: `/tmp/scoped-delete-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    if (width < 1200) await page.getByRole("link", { name: "All playbooks" }).click();
    await page.getByRole("button", { name: "+ Add playbook", exact: true }).click();
    const add = page.getByRole("dialog", { name: "Add playbook" });
    await add.getByLabel("Name", { exact: true }).fill("New playbook");
    await add.getByLabel("Purpose").fill("Handle requests");
    await check();
    await page.screenshot({ path: `/tmp/scoped-add-${width}.png`, fullPage: true });
    await add.getByRole("button", { name: "Add playbook", exact: true }).click();
    await expect(page.getByRole("tab", { name: "Description", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { name: "New playbook", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  });
}
