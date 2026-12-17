import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { GraphEnvelope, GraphNode } from "../src/api/adapters/humanGraph";

const fixture = JSON.parse(readFileSync("contracts/live/human-graph/examples/task.json", "utf8")) as GraphEnvelope<GraphNode>;
const home = fixture.project.id;
const task = fixture.data.id;
const library = "00000000-0000-0000-0000-000000000090";
const publish = "00000000-0000-0000-0000-000000000091";

async function crossProjectFixture(page: Page) {
  await page.context().addInitScript(({ fixture, home, task, library, publish }) => {
    const original = window.fetch.bind(window);
    const edge_id = "00000000-0000-0000-0000-000000000092";
    const blocker = { ...fixture.data, id: publish, title: "Fixture: Publish library", story_points: 3 };
    const dependent = { ...fixture.data, id: task, story_points: 5, labels: ["JIRA-512"] };
    const projects = [{ id: home, label: "Contract fixture" }, { id: library, label: "Fixture library" }];
    let linked = true, revision = 1;
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, window.location.href);
      if (url.pathname === "/api/v1/bootstrap" || url.pathname === "/api/v1/projects") {
        const body = await (await original(input, init)).json();
        if (url.pathname.endsWith("/bootstrap")) {
          body.data.capabilities.push({ name: "tasks.cross_project_dependencies", enabled: true, version: "1" });
        } else {
          body.data.items = projects;
          body.data.total = { value: 2, accuracy: "exact" };
        }
        return Response.json(body);
      }
      const project = projects.find(item => url.pathname.startsWith(`/api/human/projects/${item.id}/`));
      if (!project) return original(input, init);
      const tasks = `/api/human/projects/${project.id}/tasks`;
      const incoming = project.id === home;
      const node = incoming ? dependent : blocker;
      const graph = (data: unknown) => Response.json({ ...fixture, project: {
        ...fixture.project, id: project.id, name: project.label,
      }, data });
      if (url.pathname === tasks) {
        const match = url.searchParams.get("label");
        return graph({ items: !match || node.labels.includes(match) ? [node] : [], next_cursor: null });
      }
      if (url.pathname === `${tasks}/${node.id}/graph`) return graph({ root_id: node.id, nodes: [node], edges: [], truncated: false });
      if (url.pathname === `${tasks}/${node.id}/work`) return graph({ task_id: node.id, version: String(revision), task_state: "active",
        readiness: { state: incoming && linked ? "waiting" : "ready", complete: true, blockers: [], reasons: [] }, parent: null, execution: null });
      if (!url.pathname.endsWith("/cross-project-dependencies")) return original(input, init);
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        if (body.expected_version !== String(revision) || (linked
          ? body.action !== "remove" || body.edge_id !== edge_id
          : body.action !== "add" || body.blocker_id !== publish || body.blocker_project_id !== library)) {
          return Response.json({ error: "conflict" }, { status: 409 });
        }
        linked = !linked;
        return Response.json({ edge_id, version: String(++revision) });
      }
      const other = incoming ? blocker : dependent;
      const items = linked ? [{ edge_id, task_id: node.id, satisfied: false, direction: incoming ? "incoming" : "outgoing",
        other: { project_id: incoming ? library : home, project_name: incoming ? "Fixture library" : "Contract fixture",
          enabled: true, task_id: other.id, title: other.title, task_state: other.task_state } }] : [];
      if (url.pathname.startsWith(tasks)) return Response.json({ task_id: node.id, version: String(revision), can_add: true, items, next_cursor: null });
      return Response.json({ project_id: project.id, items, next_cursor: null });
    };
  }, { fixture, home, task, library, publish });
}

for (const width of [1440, 390, 320]) {
  test(`cross-project dependencies in the chart and inspector at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 1440 ? 960 : 844 });
    await crossProjectFixture(page);
    await page.goto("/work?view=gantt");
    const chart = page.getByRole("region", { name: "Scrollable dependency tracks" });
    await chart.waitFor();
    for (const projectId of [home, library]) {
      const button = chart.locator(`[data-gantt-project="${projectId}"] button`);
      await expect(button).toBeVisible();
      if (await button.getAttribute("aria-expanded") === "false") await button.click();
    }
    const arrow = chart.locator("path[data-cross]");
    await expect(arrow).toHaveCount(1);
    const row = chart.getByRole("link", { name: /Contract fixture: task inspection/ });
    await expect(row).toHaveAccessibleDescription(/Waits for Fixture library · Fixture: Publish library/);
    await page.screenshot({ path: info.outputPath(`chart-${width}.png`) });
    await row.locator("[data-gantt-label]").click();
    await page.getByRole("button", { name: "Dependencies and hierarchy" }).click();
    await page.getByRole("button", { name: width === 1440 ? "More actions" : "Task actions" }).click();
    await page.getByRole("menuitem", { name: "Cross-project dependencies" }).click();
    await expect(page.getByRole("heading", { name: "Cross-project dependencies" })).toBeFocused();
    const list = page.getByRole("list", { name: "Cross-project dependencies" });
    const remove = list.getByRole("button", { name: "Remove blocker Fixture: Publish library" });
    await expect(remove).toBeVisible();
    await remove.evaluate(element => element.scrollIntoView({ block: "center" }));
    await expect(list.getByRole("link")).toHaveAttribute("href", new RegExp(`/work/${publish}.*${library}`));
    await page.screenshot({ path: info.outputPath(`dependencies-${width}.png`) });
    await remove.click();
    await list.getByRole("button", { name: "Remove blocker" }).click();
    await expect(page.getByText("Dependency removed.")).toBeVisible();
    await expect(arrow).toHaveCount(0);
    await page.getByRole("button", { name: "Add blocker", exact: true }).click();
    await page.getByLabel("Prerequisite project").selectOption(library);
    const select = page.getByRole("combobox", { name: "Prerequisite", exact: true });
    await select.selectOption(publish);
    await select.evaluate(element => element.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: info.outputPath(`picker-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    if (width === 1440) {
      const result = await new AxeBuilder({ page }).include('[data-section="hierarchy"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(result.violations.map(v => v.id)).toEqual([]);
    }
    await page.getByRole("button", { name: "Add dependency" }).click();
    await expect(page.getByText("Dependency added.")).toBeVisible();
    if (width < 768) await page.getByRole("link", { name: "Close task" }).click();
    await expect(arrow).toHaveCount(1);
  });
}

test("label matches retain cross-project prerequisites as context", async ({ page }) => {
  await crossProjectFixture(page);
  await page.goto("/work?view=gantt&label=JIRA-512");
  const chart = page.getByRole("region", { name: "Scrollable dependency tracks" });
  await chart.waitFor();
  for (const projectId of [home, library]) {
    const button = chart.locator(`[data-gantt-project="${projectId}"] button`);
    await expect(button).toBeVisible();
    if (await button.getAttribute("aria-expanded") === "false") await button.click();
  }
  await expect(chart.locator("path[data-cross]")).toHaveCount(1);
  await expect(chart.getByRole("link", { name: /Contract fixture: task inspection/ })).toHaveAttribute("data-search-match", "true");
  await expect(chart.getByRole("link", { name: /Fixture: Publish library/ })).toHaveAttribute("data-search-match", "false");
  await expect(page.getByText("1 match highlighted · 1 related task")).toBeVisible();
});
