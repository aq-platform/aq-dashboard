import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { AGENTS_HISTORY_ENABLED } from "../src/features/agents/historyFlag";

const project="00000000-0000-0000-0000-000000000001", root="00000000-0000-0000-0000-000000000003", next="00000000-0000-0000-0000-000000000004";
const scope=`scope=project:${project}`, work=`/work/${root}?${scope}`, listWork=`${work}&view=list`;
const PAGES = [
  { path: "/overview", ready: (p: Page) => p.getByRole("region", { name: "Needs your attention" }).getByRole("listitem").first() },
  { path: `/work?${scope}&view=list`, ready: (p: Page) => p.getByRole("list", { name: "Tasks" }) },
  { path: listWork, ready: (p: Page) => p.getByRole("heading", { level: 2, name: "Contract fixture: task inspection" }) },
  { path: `${work}&view=graph&root=${root}`, ready: (p: Page) => p.getByRole("region", { name: "Dependency graph" }) },
  ...(AGENTS_HISTORY_ENABLED ? [{ path: "/agents/sessions", ready: (p: Page) => p.getByRole("list", { name: "Session history" }) }] : []),
  { path: "/agents/sess-07", ready: (p: Page) => p.getByRole("heading", { level: 2, name: "Worker 07" }) },
];

const VIEWPORTS = [
  { name: "phone-320", width: 320, height: 640 },
  { name: "desktop-1440", width: 1440, height: 900 },
];

for (const vp of VIEWPORTS) {
  test.describe(vp.name, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });
    for (const pg of PAGES) {
      test(`${pg.path} reflows and passes axe`, async ({ page }) => {
        await page.goto(pg.path);
        await expect(pg.ready(page)).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        );
        expect(overflow).toBe(false);
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
      });
    }

    test("Back from a task restores focus to its row", async ({ page }) => {
      await page.goto(`/work?${scope}&view=list`);
      const link = page.getByRole("list", { name: "Tasks" }).getByRole("link", { name: "Contract fixture: task inspection" });
      await link.click();
      await expect(page.getByRole("heading", { level: 2, name: "Contract fixture: task inspection" })).toBeFocused();
      await page.goBack();
      await expect(link).toBeFocused();
    });
  });
}

test("desktop shows list and inspector side by side", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(listWork);
  await expect(page.getByRole("list", { name: "Tasks" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Contract fixture: task inspection" })).toBeVisible();
});

test("phone shows the task detail instead of the list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(listWork);
  await expect(page.getByRole("heading", { level: 2, name: "Contract fixture: task inspection" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Tasks" })).toBeHidden();
});

test("search is a real modal: focus stays inside and Escape returns it", async ({ page }) => {
  await page.goto(`/overview?${scope}`);
  const button = page.getByRole("button", { name: "Search" });
  await expect(button).toBeVisible();
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Search" });
  await expect(dialog.getByRole("searchbox")).toBeFocused();
  await dialog.getByRole("searchbox").fill("recovery");
  await expect(dialog.getByRole("link").first()).toBeVisible();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement) || document.activeElement === document.body)).toBe(true);
  }
  await dialog.getByRole("button",{name:"Close search"}).focus();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
});

test("graph nodes are keyboard reachable and selection keeps positions", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${work}&view=graph&root=${root}`);
  const node = page.getByRole("region",{name:"Scrollable task graph"}).getByRole("link", { name: /Fixture: verify recovery/ });
  const offset = () => node.evaluate((el: HTMLElement) => [el.offsetLeft, el.offsetTop]);
  const before = await offset();
  await node.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/work/${next}`));
  await expect(node).toHaveAttribute("aria-current", "page");
  expect(await offset()).toEqual(before);
});

// Gap audit W20 (WK-F): on phone, selection inside the graph stays in the graph (a summary
// sheet); "Open task" opens the detail, and Back returns to the graph on the selected node.
test("phone: Graph opens from a task, a node opens its detail and Back returns to the graph", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${work}&view=graph`);
  const graph = page.getByRole("region", { name: "Dependency graph" });
  await expect(graph).toBeVisible();
  const node = () => graph.getByRole("region", { name: "Scrollable task graph" }).getByRole("link", { name: /Fixture: verify recovery/ });
  await node().click();
  await expect(page).toHaveURL(/view=graph/);
  const sheet = graph.getByRole("region", { name: "Fixture: verify recovery" });
  await sheet.getByRole("link", { name: "Open task" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Fixture: verify recovery" })).toBeVisible();
  await expect(graph).toBeHidden();
  await page.goBack();
  await expect(graph).toBeVisible();
  await expect(node()).toBeFocused();
});

test("returning to Work retains the served list without proposed task requests", async ({ page }) => {
  await page.goto(`/work?${scope}&view=list`);
  const list = page.getByRole("list", { name: "Tasks" });
  await expect(list.getByRole("listitem")).toHaveCount(7);
  await page.getByRole("navigation", { name: "Primary", exact: true }).getByRole("link", { name: "Agents" }).click();
  await expect(page.getByRole("heading", { name: "Agents", level:1 })).toBeVisible();
  let proposedRequests = 0;
  page.on("request", r => { if (new URL(r.url()).pathname === "/api/v1/tasks") proposedRequests++; });
  await page.goBack();
  await expect(page.getByRole("list", { name: "Tasks" }).getByRole("listitem")).toHaveCount(7);
  expect(proposedRequests).toBe(0);
});
