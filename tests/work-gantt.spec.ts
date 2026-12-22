import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Locator, type TestInfo } from "@playwright/test";
import { readFileSync } from "node:fs";
import { projectRecord } from "../src/test/projectBindings";
import type { GraphEnvelope, GraphNode } from "../src/api/adapters/humanGraph";

const project = "00000000-0000-0000-0000-000000000001";
const replay = "00000000-0000-0000-0000-000000000105";
const scope = `scope=project:${project}`;
const chartName = "Scrollable dependency tracks";

test("Overview opens the selected task in Work Gantt and keeps the chart beside its details", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/overview");
  const motion = page.getByRole("region", { name: "Work in motion", exact: true });
  const tracks = page.getByRole("region", { name: chartName });
  const group = motion.locator(`[data-gantt-project="${project}"] button`);
  await expect(group).toBeVisible();
  if (await group.getAttribute("aria-expanded") === "false") await group.click();
  await expect(motion.getByText("Project activity summary", { exact: true })).toHaveCount(0);
  await expect(motion.getByText(/^Dependencies \(\d+\)$/)).toHaveCount(0);
  await motion.getByRole("link", { name: /Replay reconciliation Running/ }).locator("[data-gantt-label]").click();
  await expect(page).toHaveURL(new RegExp(`/work/${replay}.*view=gantt`));
  const detail = page.getByRole("region", { name: "Fixture: Replay reconciliation", exact: true });
  await expect(detail).toBeVisible();
  expect((await detail.boundingBox())!.x).toBeGreaterThan((await tracks.boundingBox())!.x);
  await expect(tracks.getByRole("link", { name: /Replay reconciliation/ })).toHaveAttribute("aria-current", "page");
  await expect(tracks.getByRole("link", { name: /Define lease contract/ })).toHaveCount(0);
  const axe = await new AxeBuilder({ page }).include("#content").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations.map(v => v.id)).toEqual([]);
});

test("wheel, keyboard zoom and drag pan preserve the All projects chart through selection", async ({ page }) => {
  await page.setViewportSize({ width: 1150, height: 820 });
  await page.goto("/work?view=gantt");
  const tracks = page.getByRole("region", { name: chartName });
  const group = tracks.locator(`[data-gantt-project="${project}"] button`);
  await expect(group).toBeVisible();
  if (await group.getAttribute("aria-expanded") === "false") await group.click();
  await tracks.focus();
  await page.keyboard.press("+");
  await page.keyboard.press("+");
  await page.keyboard.press("+");
  await page.keyboard.press("+");
  await page.keyboard.press("+");
  await page.keyboard.press("+");
  const zoom = page.getByRole("button", { name: "Zoom 175%. Reset zoom" });
  await expect(zoom).toBeVisible();
  const rootLabel = tracks.getByRole("link", { name: /Replay reconciliation/ }).locator("[data-gantt-label]");
  const initialLabelX = (await rootLabel.boundingBox())!.x;
  const box = (await tracks.boundingBox())!;
  await page.mouse.move(box.x + 380, box.y + box.height - 28);
  await page.mouse.wheel(0, 190);
  await expect.poll(() => tracks.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Return to start" }).click();
  await expect.poll(() => tracks.evaluate(el => el.scrollLeft)).toBe(0);
  // Drag can start on a task name without opening its inspector.
  const label = (await rootLabel.boundingBox())!;
  await page.mouse.move(label.x + 120, label.y + label.height / 2);
  await page.mouse.down();
  await page.mouse.move(label.x + 45, label.y + label.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => tracks.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  expect((await rootLabel.boundingBox())!.x).toBe(initialLabelX);
  await expect(page).toHaveURL(/\/work\?view=gantt$/);
  await page.getByRole("button", { name: "Return to start" }).click();
  await expect.poll(() => tracks.evaluate(el => el.scrollLeft)).toBe(0);
  await rootLabel.click();
  await expect(page).toHaveURL(new RegExp(`taskProject=${project}`));
  await expect(tracks.getByText("Contract fixture", { exact: true })).toBeVisible();
  await expect(zoom).toBeVisible();
  await expect(page.getByRole("region", { name: "Fixture: Replay reconciliation", exact: true })).toBeVisible();
});

test.describe("phone Gantt", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("tracks pan internally and a task can close back to the same chart", async ({ page }, testInfo) => {
    await page.goto(`/work?${scope}`);
    await page.getByRole("button", { name: "Gantt", exact: true }).click();
    const tracks = page.getByRole("region", { name: chartName });
    await expect(tracks).toBeVisible();
    expect(await tracks.evaluate(el => el.scrollWidth)).toBeGreaterThan(await tracks.evaluate(el => el.clientWidth));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.getByRole("button", { name: "Zoom out" }).tap();
    const zoom = page.getByRole("button", { name: "Zoom 88%. Reset zoom" });
    await expect(zoom).toBeVisible();
    await tracks.getByRole("link", { name: /Replay reconciliation/ }).locator("[data-gantt-label]").tap();
    await expect(page.getByRole("heading", { name: "Fixture: Replay reconciliation", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Close task" }).tap();
    await expect(zoom).toBeVisible();
    await expect(tracks.getByRole("link", { name: /Replay reconciliation/ })).toBeFocused();
    if (process.env.GANTT_EVIDENCE) await page.screenshot({ animations: "disabled", path: testInfo.outputPath("gantt-phone.png") });
  });
});

const id = (suffix: string) => `00000000-0000-0000-0000-000000000${suffix}`;

function branchingFixture() {
  const fixture = JSON.parse(readFileSync("contracts/live/human-graph/examples/task.json", "utf8")) as GraphEnvelope<GraphNode>;
  const items = [
    { ...fixture.data, id: replay, title: "Fixture: Replay reconciliation", labels: ["JIRA-512"], task_state: "active", state: "running", story_points: 5 },
    { ...fixture.data, id: id("104"), title: "Fixture: Approve recovery plan", labels: ["JIRA-5120"], task_state: "active", state: "waiting", story_points: 3 },
    { ...fixture.data, id: id("106"), title: "Fixture: Implement safe recovery", task_state: "draft", state: "draft", story_points: 8 },
    { ...fixture.data, id: id("107"), title: "Fixture: Validate crash recovery", body: "Review JIRA-512", task_state: "draft", state: "draft", story_points: null },
  ];
  const dependencies = [[replay, id("104")], [replay, id("106")], [id("104"), id("107")], [id("106"), id("107")]]
    .map(([source, target], index) => ({ id: id(`20${index}`), source, target, edge_type: "blocks", version: "1", description: null,
      source_revision: null, target_revision: null }));
  const attempt = { attempt_id: id("301"), session_id: id("302"), status: "running" };
  return { project: fixture.project, items, dependencies, replay, attempt };
}

async function installBranchingFixture(page: Page, delivery: false | "merge_queued" | "awaiting_checks" = false) {
  await page.clock.install();
  await page.context().addInitScript(({ project, items, dependencies, replay, attempt, delivery }) => {
    const fetch = window.fetch.bind(window);
    // Init-script ordering is unspecified: read the clock on the first task
    // request, after Playwright has restored it for this document. Refreshes
    // keep that deadline; navigation gives List an independent observation.
    let validUntil: number | undefined;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, window.location.href);
      const path = `/api/human/projects/${project.id}/tasks`;
      if (url.pathname === path) validUntil ??= Date.now() + 15_000;
      const completed = sessionStorage.getItem("gantt-fixture-completed") === "true";
      const tasks = items.map(task => {
        if (delivery && task.title.endsWith("Approve recovery plan")) return {
          ...task, state: "held", reason: { code: delivery, valid_until_ms: validUntil },
        };
        if (delivery && task.title.endsWith("Implement safe recovery")) return { ...task, task_state: "active", state: "held" };
        if (!completed) return task;
        if (task.id === replay) return { ...task, task_state: "completed", state: undefined, version: "2" };
        return task.state === "waiting" ? { ...task, state: "ready" } : task;
      });
      const wrap = (data: unknown) => Promise.resolve(Response.json({
        contract: "human-graph-1", project, observed_at: new Date().toISOString(), data,
      }));
      if (url.pathname === "/api/human/work/label-progress") {
        const key = url.searchParams.get("label");
        const groups = key !== "JIRA-512" ? [] : [{
          label: key, task_counts: { draft: 0, active: 1, completed: 0, canceled: 0 },
          story_points: { draft: 0, active: 5, completed: 0, canceled: 0 },
          unestimated_tasks: 0, document_count: 0, documents: [], documents_truncated: false,
          percent_complete: { by_count: 0, by_points: 0 },
        }];
        return Promise.resolve(Response.json({ contract: "human-work-label-progress-1", groups, has_more: false, unavailable_projects: 0 }));
      }
      if (url.pathname === path) {
        const q = url.searchParams.get("q");
        const label = url.searchParams.get("label");
        const matches = tasks.filter(task => (!label || task.labels.includes(label)) &&
          (!q || task.title.includes(q) || task.body?.includes(q) || task.labels.includes(q)));
        return wrap({ items: matches, next_cursor: null, executions: completed || !matches.some(t => t.id === replay) ? [] : [{ ...attempt, task_id: replay }] });
      }
      if (url.pathname.startsWith(path + "/") && url.pathname.endsWith("/graph")) {
        const id = url.pathname.split("/").at(-2);
        const edges = dependencies.filter(edge => [edge.source, edge.target].some(endpoint => endpoint === id));
        const linked = new Set([id, ...edges.flatMap(edge => [edge.source, edge.target])]);
        return wrap({ root_id: id, nodes: tasks.filter(task => linked.has(task.id)), edges, truncated: false });
      }
      return fetch(input, init);
    };
  }, { ...branchingFixture(), delivery });
}

function branchingTracks(page: Page) {
  const tracks = page.getByRole("region", { name: chartName });
  const running = tracks.getByRole("link", { name: /Replay reconciliation Running/ });
  const approval = tracks.getByRole("link", { name: /Approve recovery plan Waiting/ });
  const implementation = tracks.getByRole("link", { name: /Implement safe recovery/ });
  const join = tracks.getByRole("link", { name: /Validate crash recovery/ });
  const connector = (index: number) => tracks.locator(`[data-gantt-dependency$="/${id(`20${index}`)}"]`);
  const path = (index: number) => connector(index).getAttribute("d");
  return { tracks, running, approval, implementation, join, connector, path };
}

const bar = (link: Locator) => link.locator("[data-gantt-bar]");
const offset = (link: Locator) => bar(link).evaluate(el => (el as HTMLElement).offsetLeft);

async function checkBarGeometry({ running, approval, implementation, join }: ReturnType<typeof branchingTracks>) {
  const firstColumn = await offset(running);
  const secondColumn = await offset(approval);
  expect(secondColumn).toBeGreaterThan(firstColumn);
  expect(await offset(implementation)).toBe(secondColumn);
  const approvalY = (await bar(approval).boundingBox())!.y;
  const implementationY = (await bar(implementation).boundingBox())!.y;
  expect(approvalY).not.toBe(implementationY);
  expect((await bar(join).boundingBox())!.y).toBeGreaterThan(Math.max(approvalY, implementationY));
  const joinStart = await offset(join);
  const unit = (secondColumn - firstColumn) / 5;
  expect(joinStart - secondColumn).toBe(8 * unit);
  const approvalWidth = (await bar(approval).boundingBox())!.width;
  const implementationWidth = (await bar(implementation).boundingBox())!.width;
  expect(implementationWidth - approvalWidth).toBe(5 * unit);
  return { firstColumn, joinStart, unit };
}

async function checkOverviewBranch(page: Page, testInfo: TestInfo) {
  if (process.env.GANTT_EVIDENCE) await page.screenshot({ animations: "disabled", path: testInfo.outputPath("gantt-branching-desktop.png") });
  const overview = await page.context().newPage();
  await overview.setViewportSize({ width: 1440, height: 900 });
  await overview.goto("/overview");
  const motion = overview.getByRole("region", { name: "Work in motion", exact: true });
  const group = motion.locator(`[data-gantt-project="${project}"] button`);
  await expect(group).toBeVisible();
  if (await group.getAttribute("aria-expanded") === "false") await group.click();
  // Both branches and the shared downstream task belong in the default view.
  await expect(motion.getByRole("link", { name: /Validate crash recovery/ })).toHaveCount(1);
  await expect(motion.locator("[data-gantt-dependency]")).toHaveCount(4);
  await expect(motion.getByRole("button", { name: /Show other work/ })).toHaveCount(0);
  if (process.env.GANTT_EVIDENCE) {
    await motion.getByRole("button", { name: "Zoom out" }).click();
    await motion.getByRole("button", { name: "Zoom out" }).click();
    for (const width of [1440, 390, 320]) {
      await overview.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      await motion.getByRole("region", { name: chartName }).evaluate(el => el.scrollIntoView({ block: "center" }));
      expect(await overview.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await overview.screenshot({ animations: "disabled", path: testInfo.outputPath(`gantt-branching-overview-${width}.png`) });
    }
  }
  await overview.close();
}

test("story points set bar lengths and a shared dependent waits for the latest finish", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installBranchingFixture(page);
  await page.goto(`/work?${scope}&view=gantt`);
  const branch = branchingTracks(page);
  const { tracks, running, join, path, connector } = branch;
  await expect(running).toBeVisible();
  await expect(running).toHaveAccessibleName(/2 dependents/);
  // The two branches may be visited in either order.
  const bothBranches = "(?:Fixture: Approve recovery plan, Fixture: Implement safe recovery|Fixture: Implement safe recovery, Fixture: Approve recovery plan)";
  await expect(running).toHaveAccessibleDescription(new RegExp(`Blocks ${bothBranches}`));
  await expect(join).toHaveAccessibleDescription(new RegExp(`Waits for ${bothBranches}`));
  await expect(page.getByText(/^Dependencies \(\d+\)$/)).toHaveCount(0);
  await expect(join).toHaveCount(1);
  await expect(join).toHaveAccessibleName(/2 prerequisites/);
  const { firstColumn, joinStart, unit } = await checkBarGeometry(branch);
  await expect(join).toHaveAccessibleName(/Unestimated/);
  await expect(join).toHaveAttribute("data-unestimated", "true");
  const ruler = tracks.getByRole("group", { name: "Story points" });
  await expect(ruler.getByText("0", { exact: true })).toBeVisible();
  await expect(ruler.getByText("5", { exact: true })).toBeVisible();
  const forkSegment = (d: string | null) => d?.split(" V ")[0];
  expect(forkSegment(await path(0))).toBe(forkSegment(await path(1)));
  expect(await path(0)).not.toBe(await path(1));
  const bend = (d: string | null) => d?.match(/ H ([-\d.]+) V /)?.[1];
  expect(bend(await path(2))).not.toBe(bend(await path(3)));
  await running.locator("[data-gantt-label]").hover();
  await expect(connector(0)).toHaveAttribute("data-highlight", "true");
  await expect(connector(1)).toHaveAttribute("data-highlight", "true");
  await checkOverviewBranch(page, testInfo);
  await bar(running).click();
  await expect(page.getByRole("heading", { name: "Fixture: Replay reconciliation", exact: true })).toBeVisible();

  await page.evaluate(() => sessionStorage.setItem("gantt-fixture-completed", "true"));
  await page.clock.fastForward(21_000);
  await expect(tracks.getByRole("link", { name: /Replay reconciliation/ })).toHaveCount(0);
  await expect.poll(() => offset(tracks.getByRole("link", { name: /Approve recovery plan Ready/ }))).toBe(firstColumn);
  await expect.poll(() => offset(join)).toBe(joinStart - 5 * unit);
  await expect(page.getByRole("heading", { name: "Fixture: Replay reconciliation", exact: true })).toBeVisible();
});

const taskBase = () => (JSON.parse(readFileSync("contracts/live/human-graph/examples/task.json", "utf8")) as GraphEnvelope<GraphNode>).data;
type ListFixture = { projects: { id: string; label: string; tasks: GraphNode[] }[]; workspace: string; replaceProjects: boolean; truncated?: boolean };

/** Serves each fixture project's task list in pages of 25 with `c<offset>` cursors, and records every list read. */
async function installTaskLists(page: Page, fixture: ListFixture) {
  await page.clock.install();
  await page.context().addInitScript(({ projects, workspace, replaceProjects, truncated }) => {
    const reads: string[] = [];
    const dataReads: string[] = [];
    Object.assign(window, { ganttListReads: reads, ganttDataReads: dataReads });
    const fetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, window.location.href);
      if (projects.some(project => url.pathname.startsWith(`/api/human/projects/${project.id}/`))) dataReads.push(url.pathname);
      if (replaceProjects && url.pathname === "/api/v1/projects") {
        const body = await (await fetch(input, init)).json();
        body.data.items = projects.map(({ id, label }) => ({ id, label }));
        body.data.total = { value: projects.length, accuracy: "exact" };
        return Response.json(body);
      }
      const match = url.pathname.match(/^\/api\/human\/projects\/([^/]+)\/tasks(?:\/([^/]+)\/graph)?$/);
      const project = match && projects.find(p => p.id === match[1]);
      if (!match || !project) return fetch(input, init);
      const wrap = (data: unknown) => Response.json({
        contract: "human-graph-1", project: { id: project.id, name: project.label, revision: "1", workspace_id: workspace }, observed_at: new Date().toISOString(), data,
      });
      if (match[2]) return wrap({ root_id: match[2], nodes: project.tasks.filter(task => task.id === match[2]), edges: [], truncated: Boolean(truncated) });
      reads.push(`${project.id}?${url.searchParams}`);
      const offset = Number(url.searchParams.get("cursor")?.slice(1) ?? 0);
      const items = project.tasks.slice(offset, offset + 25);
      return wrap({ items, next_cursor: offset + 25 < project.tasks.length ? `c${offset + 25}` : null, executions: [] });
    };
  }, fixture);
}

const listReads = (page: Page) => page.evaluate(() => [...(window as unknown as { ganttListReads: string[] }).ganttListReads]);
const clearListReads = (page: Page) => page.evaluate(() => { (window as unknown as { ganttListReads: string[] }).ganttListReads.length = 0; });

function fixtureTasks(prefix: string, count: number, label: string, state = "active") {
  const base = taskBase();
  return Array.from({ length: count }, (_, index) => ({
    ...base, id: `${prefix}${String(index + 1).padStart(4, "0")}`, title: `${label} task ${String(index + 1).padStart(3, "0")}`, task_state: state, state: state === "active" ? "ready" : undefined, story_points: 2,
  }) as GraphNode);
}

test("All projects loads further projects as the tracks scroll to their end and polls only loaded projects", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const names = ["aq-server", "aq-worker", "aq-dashboard", "museum", "review-marketplace", "aq-playbooks", "aq-git"];
  const projects = names.map((label, index) => ({
    id: `00000000-0000-0000-0000-0000000004${index}0`, label,
    // aq-playbooks has only completed tasks: it keeps its row and says why it has no tracks.
    tasks: fixtureTasks(`00000000-0000-0000-0000-0000004${index}`, label === "aq-playbooks" ? 2 : 5, label, label === "aq-playbooks" ? "completed" : "active"),
  }));
  await installTaskLists(page, { projects, workspace: id("002"), replaceProjects: true });
  // This pagination test explicitly opens every project; defaults are covered below.
  await page.addInitScript(projects => localStorage.setItem("aq.dashboard.gantt.expanded", JSON.stringify(
    Object.fromEntries(projects.map(project => [project.id, true])),
  )), projects);
  await page.goto("/work?view=gantt");
  const tracks = page.getByRole("region", { name: chartName });
  const groups = tracks.locator("[data-gantt-project]");
  await expect(groups).toHaveCount(4);
  await expect(page.getByText("Showing 4 of 7 projects. Scroll to the end of the tracks to load more.")).toBeVisible();
  await expect(tracks.getByRole("link", { name: /aq-server task 001/ })).toBeVisible();
  const loadProjects = tracks.getByRole("button", { name: "Load more projects (3 more)" });
  await expect(loadProjects).toBeAttached();
  await expect(loadProjects).not.toBeInViewport();

  // A poll re-reads the loaded projects only.
  await clearListReads(page);
  await page.clock.fastForward(21_000);
  await expect.poll(async () => new Set((await listReads(page)).map(read => read.split("?")[0])).size).toBe(4);
  expect(new Set((await listReads(page)).map(read => read.split("?")[0]))).toEqual(new Set(projects.slice(0, 4).map(p => p.id)));

  await tracks.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(groups).toHaveCount(7);
  await expect(groups).toHaveText(names.map(name => new RegExp(`^${name}`)));
  await expect(page.getByText(/Showing \d+ of 7 projects/)).toHaveCount(0);
  await expect(tracks.getByRole("button", { name: /Load more projects/ })).toHaveCount(0);
  await expect(groups.filter({ hasText: "aq-playbooks" }).getByRole("note")).toHaveText("No unfinished tasks");
  await expect(tracks.getByRole("link", { name: /aq-git task 005/ })).toHaveCount(1);
  if (process.env.GANTT_EVIDENCE) {
    await groups.filter({ hasText: "aq-playbooks" }).scrollIntoViewIfNeeded();
    await page.screenshot({ animations: "disabled", path: testInfo.outputPath("gantt-all-projects.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ animations: "disabled", path: testInfo.outputPath("gantt-all-projects-phone.png") });
  }
});

test("a project with more than 100 open tasks loads the rest from its list cursor", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const tasks = fixtureTasks("00000000-0000-0000-0000-00000050", 130, "Bulk");
  await installTaskLists(page, { projects: [{ id: project, label: "Contract fixture", tasks }], workspace: id("002"), replaceProjects: false });
  await page.goto(`/work?${scope}&view=gantt`);
  const tracks = page.getByRole("region", { name: chartName });
  const rows = tracks.locator("[data-task-id]");
  await expect(rows).toHaveCount(100);
  await expect(page.getByText("Some tasks or dependencies are unavailable in this view.")).toBeVisible();
  const more = tracks.getByRole("button", { name: "Load more tasks for Contract fixture" });
  await expect(more).toBeVisible();
  await clearListReads(page);
  if (process.env.GANTT_EVIDENCE) {
    await more.scrollIntoViewIfNeeded();
    await page.screenshot({ animations: "disabled", path: testInfo.outputPath("gantt-load-more-tasks.png") });
  }
  await more.click();
  await expect(rows).toHaveCount(130);
  await expect(tracks.getByRole("link", { name: /Bulk task 130/ })).toHaveCount(1);
  await expect(more).toHaveCount(0);
  await expect(page.getByText("Some tasks or dependencies are unavailable in this view.")).toHaveCount(0);
  // The next batch continued from the cursor after the first 100 tasks instead of re-reading them.
  expect(await listReads(page)).toEqual([`${project}?limit=25&sort=readiness&cursor=c100`, `${project}?limit=25&sort=readiness&cursor=c125`]);
});


test("partial tracks have no manual refresh and continue polling", async ({ page }) => {
  const tasks = fixtureTasks("00000000-0000-0000-0000-00000050", 1, "Partial");
  await installTaskLists(page, {
    projects: [{ id: project, label: "Contract fixture", tasks }],
    workspace: id("002"), replaceProjects: false, truncated: true,
  });
  await page.goto(`/work?${scope}`);
  const tracks = page.getByRole("region", { name: chartName });
  await expect(tracks.getByRole("link", { name: /Partial task 001/ })).toBeVisible();
  await expect(page.getByText("Some tasks or dependencies are unavailable in this view.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh tracks" })).toHaveCount(0);
  await clearListReads(page);
  await page.clock.fastForward(21_000);
  await expect.poll(async () => (await listReads(page)).length).toBeGreaterThan(0);
  await expect(tracks.getByRole("link", { name: /Partial task 001/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh tracks" })).toHaveCount(0);
});


for (const width of [1440, 390, 320]) {
  test(`Find tasks keeps matching tracks, related tasks and scope at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await installBranchingFixture(page);
    await page.goto(`/work?${scope}&view=gantt&state=active`);
    const input = page.getByRole("searchbox", { name: "Search tasks" });
    await input.fill("JIRA-512");
    await input.press("Enter");
    const direct = page.locator("[data-search-match=true]");
    await expect(direct).toHaveCount(2);
    await expect(page.locator("[data-gantt-dependency]")).toHaveCount(4);
    await input.fill("label:JIRA-512");
    await input.press("Enter");
    await expect(direct).toHaveCount(1);
    await expect(direct).toHaveAccessibleName(/Replay reconciliation/);
    await expect(page.locator("[data-search-match=false]")).toHaveCount(3);
    await expect(page.locator("[data-gantt-dependency]")).toHaveCount(4);
    await expect(page.locator("summary").filter({ hasText: "JIRA-512" })).toContainText("0 of 1 task completed");
    await expect(page.getByRole("button", { name: "Gantt", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: testInfo.outputPath(`label-gantt-${width}.png`) });
    await page.getByRole("button", { name: "List", exact: true }).click();
    const list = page.getByRole("list", { name: "Tasks" });
    await expect(list).toContainText("Replay reconciliation");
    await expect(list).not.toContainText("Validate crash recovery");
    await expect(input).toHaveValue("label:JIRA-512");
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
      view: "list", scope: `project:${project}`, state: "active", label: "JIRA-512",
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: testInfo.outputPath(`label-list-${width}.png`) });
    await input.fill("label:missing");
    await input.press("Enter");
    await expect(page.getByText("No records returned for this search.")).toBeVisible();
  });
}


test("project groups default from supervisor state, persist toggles and stop collapsed reads", async ({ page }, testInfo) => {
  const projects = ["Fixture running", "Fixture stopped"].map((label, i) => ({
    id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, label,
    tasks: fixtureTasks(`00000000-0000-0000-0000-0000006${i}`, 3, label).map((task, j) => j === 0 ? { ...task, state: "running" as const } : task),
  }));
  const fleet = JSON.parse(readFileSync("contracts/live/supervisors/list.example.json", "utf8"));
  const bindings = projects.map((project, i) => {
    const record = projectRecord(i + 1);
    record.binding.name = project.label;
    return record;
  });
  await installTaskLists(page, { projects, workspace: id("002"), replaceProjects: true });
  await page.addInitScript(({ projects, fleet, bindings }) => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname === "/api/v1/bootstrap") {
        const response = await fetch(input, init);
        const body = await response.json();
        body.data.capabilities = [
          ...body.data.capabilities.filter((c: { name: string }) => c.name !== "supervisor.history.read"),
          { name: "supervisor.history.read", version: "1", enabled: true },
        ];
        return Response.json(body);
      }
      if (url.pathname === "/api/supervisors") return Response.json({
        ...fleet, supervisors: projects.map((project, i) => ({
          ...fleet.supervisors[0], project_id: project.id, enabled: i === 0, phase: i === 0 ? "running" : "stopped",
        })),
      });
      if (url.pathname === "/api/projects") return Response.json({ items: bindings, next_cursor: null });
      return fetch(input, init);
    };
  }, { projects, fleet, bindings });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/overview");
  const motion = page.getByRole("region", { name: "Work in motion", exact: true });
  const running = motion.getByRole("button", { name: /(?:Expand|Collapse) Fixture running/ });
  const stopped = motion.getByRole("button", { name: /(?:Expand|Collapse) Fixture stopped/ });
  await expect(running).toHaveAttribute("aria-expanded", "true");
  await expect(stopped).toHaveAttribute("aria-expanded", "false");
  await expect(motion.getByRole("link", { name: /Fixture running task 001/ })).toBeVisible();
  await expect(motion.getByRole("link", { name: /Fixture stopped task/ })).toHaveCount(0);
  const dataReads = () => page.evaluate(() => (window as unknown as { ganttDataReads: string[] }).ganttDataReads);
  expect((await dataReads()).filter(path => path.includes(projects[1]!.id))).toEqual([]);
  const capture = async (name: string) => {
    await motion.scrollIntoViewIfNeeded();
    const path = testInfo.outputPath(name);
    await page.screenshot({ path, animations: "disabled" });
    await testInfo.attach(name, { path, contentType: "image/png" });
  };
  await stopped.focus();
  await page.keyboard.press("Enter");
  await expect(stopped).toHaveAttribute("aria-expanded", "true");
  await expect(motion.getByRole("link", { name: /Fixture stopped task 001/ })).toHaveCount(1);
  await capture("gantt-expanded-desktop.png");
  await page.setViewportSize({ width: 390, height: 844 });
  await capture("gantt-expanded-phone.png");
  await running.click();
  await stopped.click();
  await expect(motion.locator("[data-task-id]")).toHaveCount(0);
  await capture("gantt-collapsed-phone.png");
  await page.setViewportSize({ width: 1440, height: 900 });
  await capture("gantt-collapsed-desktop.png");
  const before = await dataReads();
  await page.clock.fastForward(41_000);
  expect(await dataReads()).toEqual(before);
  await page.reload();
  await expect(running).toHaveAttribute("aria-expanded", "false");
  await expect(stopped).toHaveAttribute("aria-expanded", "false");
  expect(await dataReads()).toEqual([]);
  await stopped.click();
  await expect(motion.getByRole("link", { name: /Fixture stopped task 001/ })).toHaveCount(1);
  expect((await dataReads()).some(path => path.includes(projects[1]!.id))).toBe(true);
});

for (const { code, label: statusLabel, color, icon } of [
  { code: "merge_queued", label: "In merge queue", color: "rgb(169, 235, 173)", icon: ".lucide-git-merge" },
  { code: "awaiting_checks", label: "Awaiting checks", color: "rgb(212, 229, 122)", icon: ".lucide-clock-check" },
] as const) for (const width of [1440, 390, 320]) {
  test(`a ${code} hold keeps its colour until its observation expires at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    await installBranchingFixture(page, code);
    await page.goto(`/work?${scope}&view=gantt`);
    const queued = page.getByRole("link", { name: `Fixture: Approve recovery plan ${statusLabel}` });
    const held = page.getByRole("link", { name: /Implement safe recovery Held/ });
    await expect(queued).toBeVisible();
    // Bootstrap/query notifications need live timers. Freeze only after the
    // delivery row has rendered, so expiry assertions do not race wall time.
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    await expect(bar(queued).locator("span")).toHaveCSS("background-color", color);
    await expect(queued.locator(icon)).toBeVisible();
    await expect(queued).toHaveAttribute("title", new RegExp(statusLabel));
    await expect(page.getByRole("list", { name: "Delivery status legend" }).getByText(statusLabel)).toBeVisible();
    await expect(bar(held).locator("span")).toHaveCSS("background-color", "rgb(240, 180, 80)");
    const label = queued.getByText(statusLabel);
    await expect(label).toBeVisible();
    expect(await label.evaluate(el => el.getBoundingClientRect().height)).toBeLessThan(25);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (process.env.GANTT_EVIDENCE) await page.screenshot({ path: testInfo.outputPath(`${code}-gantt-${width}.png`), animations: "disabled" });
    await page.clock.fastForward(16_000);
    const expired = page.getByRole("link", { name: /Approve recovery plan Held/ });
    await expect(expired).toBeVisible();
    await expect(bar(expired).locator("span")).toHaveCSS("background-color", "rgb(240, 180, 80)");
    await page.clock.resume();
    await page.goto(`/work?${scope}&view=list`);
    const listRow = page.getByRole("link", { name: /Approve recovery plan/ });
    await expect(listRow.getByText(statusLabel)).toHaveCSS("color", color);
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    await expect(listRow.locator(icon)).toBeVisible();
    if (process.env.GANTT_EVIDENCE) await page.screenshot({ path: testInfo.outputPath(`${code}-list-${width}.png`), animations: "disabled" });
    await page.clock.fastForward(16_000);
    await expect(listRow.getByText("Held", { exact: true })).toBeVisible();
  });
}
