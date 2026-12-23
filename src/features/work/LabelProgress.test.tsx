import { screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import task from "../../../contracts/live/human-graph/examples/task.json";
import bootstrap from "../../../contracts/proposed/bootstrap.json";
import alpha from "../../../contracts/proposed/work-label-progress/label-alpha.json";
import prefixAll from "../../../contracts/proposed/work-label-progress/prefix-group.json";
import prefixOpen from "../../../contracts/proposed/work-label-progress/prefix-group-open.json";
import fixture from "../../../contracts/proposed/work-label-progress/tasks.json";
import type { GraphExecution } from "../../api/adapters/humanGraph";
import { handlersFor } from "../../mocks/handlers";
import { renderApp } from "../../test/renderApp";

const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => { server.resetHandlers(); server.events.removeAllListeners(); localStorage.clear(); });
afterAll(() => server.close());

const project = task.project;
const scope = `?scope=project:${project.id}`;
const authorized = new Set(fixture.authorized_workspaces);
const live = fixture.tasks.filter(row => !row.deleted && authorized.has(row.workspace_id));
const empty = { contract: "human-work-label-progress-1", groups: [], has_more: false, unavailable_projects: 0 };

function enableAllProjects() {
  const capabilities = [...bootstrap.data.capabilities,
    { name: "human.graph.read", version: "1", enabled: true }, { name: "human.work.tasks.read", version: "1", enabled: true },
    { name: "projects.read", version: "1", enabled: true }];
  server.use(http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data, capabilities } })));
}

/** Server-side filtering, as the fixture's Server would apply it; the dashboard under test never filters rows. */
function serverRows(params: URLSearchParams) {
  const label = params.get("label"), q = params.get("q")?.toLowerCase(), state = params.get("state");
  return live.filter(row => (!label || row.labels.includes(label)) && (!q || row.title.toLowerCase().includes(q) || row.labels.includes(params.get("q")!)) &&
    (!state || (row.task_state === "active" ? "ready" : row.task_state) === state) &&
    (params.get("sort") !== "readiness" || ["active", "draft"].includes(row.task_state)));
}

function captureReads(path: string) {
  const reads: URLSearchParams[] = [];
  server.events.on("request:start", ({ request }) => {
    const url = new URL(request.url);
    if (url.pathname === path) reads.push(url.searchParams);
  });
  return reads;
}

function allProjectTasks() {
  server.use(http.get("/api/human/work/tasks", ({ request }) => {
    const items = serverRows(new URL(request.url).searchParams).map(row => ({ id: row.id, workspace_id: row.workspace_id, title: row.title,
      task_state: row.task_state, ...(row.task_state === "active" ? { state: "ready" } : {}), updated_at: "2026-12-01T00:00:00Z" }));
    return HttpResponse.json({ contract: "human-work-task-list-1", items, projects: items.length ? [project] : [], unavailable_projects: 0, next_cursor: null });
  }));
}

const node = (row: typeof live[number]) => ({ ...task.data, id: row.id, title: row.title, task_state: row.task_state, labels: row.labels,
  ...(row.task_state === "active" ? { state: "ready" } : {}),
  ...(row.story_points === undefined ? {} : { story_points: row.story_points }) });

function projectTasks({ ignoreLabel = false, executions = [], running }: { ignoreLabel?: boolean; executions?: GraphExecution[]; running?: string } = {}) {
  server.use(
    http.get(`/api/human/projects/${project.id}/tasks`, ({ request }) => {
      const params = new URLSearchParams(new URL(request.url).searchParams);
      if (ignoreLabel) params.delete("label");
      const state = params.get("state");
      if (running && state === "running") params.delete("state");
      const items = serverRows(params).map(row => ({ ...node(row), ...(row.id === running ? { state: "running" } : {}) }))
        .filter(row => state !== "running" || row.state === "running");
      return HttpResponse.json({ ...task, data: { items, next_cursor: null, executions } });
    }),
    http.get(`/api/human/projects/${project.id}/tasks/:id`, ({ params }) => {
      const row = live.find(candidate => candidate.id === params.id);
      return row ? HttpResponse.json({ ...task, data: node(row) }) : HttpResponse.json({ code: "not_found", message: "Not found" }, { status: 404 });
    }),
  );
}

function progress(respond: (params: URLSearchParams) => Record<string, unknown> = params => params.get("label") === "group:alpha" ? alpha : empty) {
  server.use(http.get("/api/human/work/label-progress", ({ request }) => HttpResponse.json(respond(new URL(request.url).searchParams))));
}

const summary = () => screen.findByRole("region", { name: "Label group:alpha" });
const label = (router: ReturnType<typeof renderApp>["router"]) => new URLSearchParams(router.state.location.search).get("label");

test("the exact label lives in the URL, combines with search and state, and survives reload and back/forward", async () => {
  enableAllProjects(); allProjectTasks(); progress();
  const reads = captureReads("/api/human/work/tasks");
  const path = "/work?view=list&state=completed&q=Alpha&label=group%3Aalpha";
  const { router, unmount } = renderApp(path);
  const list = await screen.findByRole("list", { name: "Tasks" });
  expect(within(list).getAllByRole("listitem").map(item => item.textContent)).toEqual([
    expect.stringContaining("Alpha: ship first slice"), expect.stringContaining("Alpha: ship second slice")]);
  expect(Object.fromEntries(reads.at(-1)!)).toMatchObject({ label: "group:alpha", q: "Alpha", state: "completed" });
  expect(screen.getByRole("group", { name: "Label filter" })).toHaveTextContent("Label: group:alpha");

  await userEvent.click(screen.getByRole("button", { name: "Clear label filter group:alpha" }));
  await waitFor(() => expect(label(router)).toBeNull());
  await waitFor(() => expect(reads.at(-1)!.has("label")).toBe(false));
  expect(Object.fromEntries(reads.at(-1)!)).toMatchObject({ q: "Alpha", state: "completed" });
  expect(screen.queryByRole("region", { name: "Label group:alpha" })).toBeNull();

  await router.navigate(-1);
  await waitFor(() => expect(label(router)).toBe("group:alpha"));
  expect(await summary()).toBeVisible();
  await router.navigate(1);
  await waitFor(() => expect(label(router)).toBeNull());
  await router.navigate(-1);
  const restored = `${router.state.location.pathname}${router.state.location.search}`;
  unmount();

  renderApp(restored);
  expect(await summary()).toBeVisible();
  expect(within(await screen.findByRole("list", { name: "Tasks" })).getAllByRole("listitem")).toHaveLength(2);
  expect(reads.at(-1)!.get("label")).toBe("group:alpha");
});

test("the label summary shows the server's exact fixture totals, percentages and document links", async () => {
  enableAllProjects(); allProjectTasks(); progress();
  renderApp("/work?view=list&state=all&label=group%3Aalpha");
  const region = await summary();
  await userEvent.click(await within(region).findByText(/2 of 5 tasks completed/, {selector:"summary"}));
  const byTasks = await within(region).findByRole("progressbar", { name: "complete by tasks" });
  expect(byTasks).toHaveAttribute("aria-valuenow", "40");
  expect(byTasks).toHaveAttribute("aria-valuetext", "40%, 2 of 5 tasks completed");
  const byPoints = within(region).getByRole("progressbar", { name: "complete by points" });
  expect(Number(byPoints.getAttribute("aria-valuenow"))).toBeCloseTo(61.538, 3);
  expect(byPoints).toHaveAttribute("aria-valuetext", "61.5%, 8 of 13 points done");
  const rows = within(within(region).getByRole("table")).getAllByRole("row").map(row => row.textContent);
  expect(rows).toEqual(["StateTasksPoints", "Draft22", "Active13", "Completed28", "Canceled18"]);
  expect(within(region).getByText("1 unestimated task")).toBeVisible();
  const documents = within(region).getByRole("region", { name: "Labelled documents" });
  for (const document of alpha.groups[0]!.documents) {
    expect(within(documents).getByRole("link", { name: document.title }))
      .toHaveAttribute("href", `/knowledge/${document.id}?scope=project:${project.id}`);
  }
  expect(within(documents).queryByText(/Showing/)).toBeNull();
  expect(within(await screen.findByRole("list", { name: "Tasks" })).getAllByRole("listitem")).toHaveLength(6);
});

test("null percentages and truncated documents are shown as such, never as 0%", async () => {
  const group = { ...alpha.groups[0]!, task_counts: { draft: 0, active: 0, completed: 0, canceled: 1 }, story_points: { draft: 0, active: 0, completed: 0, canceled: 8 },
    percent_complete: { by_count: null, by_points: null }, document_count: 7, documents_truncated: true };
  enableAllProjects(); allProjectTasks(); progress(() => ({ ...alpha, groups: [group], unavailable_projects: 2 }));
  renderApp("/work?view=list&label=group%3Aalpha");
  const region = await summary();
  await userEvent.click(await within(region).findByText(/0 of 0 tasks completed/, {selector:"summary"}));
  const bar = await within(region).findByRole("progressbar", { name: "complete by tasks" });
  expect(bar).not.toHaveAttribute("aria-valuenow");
  expect(bar).toHaveAttribute("aria-valuetext", "No open or completed tasks");
  expect(within(region).getByRole("progressbar", { name: "complete by points" })).toHaveAttribute("aria-valuetext", "No estimated open or completed tasks");
  expect(within(region).queryByText(/0%/)).toBeNull();
  expect(within(region).getByText("Showing 2 of 7 documents.")).toBeVisible();
  expect(within(region).getByText("Label progress is unavailable for 2 projects.")).toBeVisible();
});

test.each([
  ["an older server without the route", () => HttpResponse.json({ code: "not_found", message: "Not found" }, { status: 404 }), "This item does not exist or is not available to you."],
  ["an unavailable Graph", () => HttpResponse.json({ request_id: "fixture", code: "unavailable", message: "Graph read unavailable", retryable: true }, { status: 503 }), "Couldn't load label progress"],
])("%s renders the read-problem state and no unfiltered rows", async (_name, respond, text) => {
  enableAllProjects(); allProjectTasks();
  server.use(http.get("/api/human/work/label-progress", respond));
  renderApp("/work?view=list&state=all&label=group%3Aalpha");
  const region = await summary();
  expect(await within(region).findByRole("alert")).toHaveTextContent(text);
  await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
  expect(screen.queryByRole("list", { name: "Tasks" })).toBeNull();
  expect(screen.queryByText("Beta: first")).toBeNull();
});

test("a project list that ignores the label is a read problem, not an unfiltered list", async () => {
  projectTasks({ ignoreLabel: true }); progress();
  renderApp(`/work${scope}&view=list&state=all&label=group%3Aalpha`);
  expect(await screen.findByText(/can't read AQ's response for tasks/)).toBeVisible();
  expect(screen.queryByText("Beta: first")).toBeNull();
});

test("a task-row label chip applies the exact label to the project list", async () => {
  projectTasks(); progress();
  const reads = captureReads(`/api/human/projects/${project.id}/tasks`);
  const { router } = renderApp(`/work${scope}&view=list&state=all`);
  const list = await screen.findByRole("list", { name: "Tasks" });
  const row = within(list).getByText("Beta: second").closest("li")!;
  await userEvent.click(within(row).getByRole("link", { name: "Filter by label group:beta" }));
  await waitFor(() => expect(label(router)).toBe("group:beta"));
  expect(await screen.findByRole("region", { name: "Label group:beta" })).toHaveTextContent("No live tasks or documents in available projects carry this label.");
  await waitFor(() => expect(screen.getByRole("list", { name: "Tasks" }).querySelectorAll(":scope > li")).toHaveLength(3));
  expect(reads.at(-1)!.get("label")).toBe("group:beta");
  expect(new URLSearchParams(router.state.location.search).get("state")).toBe("all");
  const chip = within(screen.getByRole("list", { name: "Tasks" })).getAllByRole("link", { name: "Filter by label group:beta" })[0]!;
  expect(chip).toHaveAttribute("aria-current", "true");
});

test("an inspector label chip applies the label and keeps the task open", async () => {
  projectTasks(); progress();
  const first = live[0]!;
  const { router } = renderApp(`/work/${first.id}${scope}&view=list&state=all`);
  const region = await screen.findByRole("region", { name: first.title });
  await userEvent.click(within(within(region).getByRole("list", { name: "Labels" })).getByRole("link", { name: "Filter by label group:alpha" }));
  await waitFor(() => expect(label(router)).toBe("group:alpha"));
  expect(router.state.location.pathname).toBe(`/work/${first.id}`);
  expect(await summary()).toBeVisible();
  expect(screen.getByRole("region", { name: first.title })).toBeVisible();
});

test("the bookmarked label progress view: URL-backed prefix and open-only, one row per label, links to filtered Work", async () => {
  enableAllProjects(); allProjectTasks();
  const reads = captureReads("/api/human/work/label-progress");
  progress(params => params.get("open_only") === "true" ? { ...prefixOpen, has_more: true } : params.get("label_prefix") === "group:" ? prefixAll : params.get("label") === "group:alpha" ? alpha : empty);
  const { router } = renderApp("/work/labels");
  await waitFor(() => expect(router.state.location.pathname).toBe("/work/labels"));
  expect(await screen.findByText(/Enter a label prefix/)).toBeVisible();
  expect(reads).toHaveLength(0);

  await userEvent.type(screen.getByRole("searchbox", { name: "Label prefix" }), "group:{Enter}");
  await waitFor(() => expect(new URLSearchParams(router.state.location.search).get("label_prefix")).toBe("group:"));
  const rows = await screen.findByRole("list", { name: "Label progress" });
  expect(within(rows).getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByRole("heading", { name: "2 labels" })).toBeVisible();
  expect(within(rows).getByRole("progressbar", { name: "group:alpha: complete by tasks" })).toHaveAttribute("aria-valuenow", "40");
  expect(within(rows).getByRole("progressbar", { name: "group:beta: complete by points" })).toHaveAttribute("aria-valuenow", "100");
  expect(within(rows).getAllByRole("listitem")[0]).toHaveTextContent("Tasks: 2 draft, 1 active, 2 completed, 1 canceled. Points: 2 draft, 3 active, 8 completed, 8 canceled. 1 unestimated task. 2 documents.");
  expect(Object.fromEntries(reads.at(-1)!)).toEqual({ label_prefix: "group:", limit: "100" });

  await userEvent.click(screen.getByRole("checkbox", { name: "Only labels with open tasks" }));
  await waitFor(() => expect(new URLSearchParams(router.state.location.search).get("open_only")).toBe("1"));
  await waitFor(() => expect(within(screen.getByRole("list", { name: "Label progress" })).getAllByRole("listitem")).toHaveLength(1));
  expect(screen.getByText("More labels match this prefix. Narrow the prefix to see them.")).toBeVisible();
  expect(Object.fromEntries(reads.at(-1)!)).toEqual({ label_prefix: "group:", open_only: "true", limit: "100" });

  await router.navigate(-1);
  await waitFor(() => expect(within(screen.getByRole("list", { name: "Label progress" })).getAllByRole("listitem")).toHaveLength(2));
  await router.navigate(1);

  await userEvent.click(await screen.findByRole("link", { name: "Open Work filtered by group:alpha" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/work"));
  expect(label(router)).toBe("group:alpha");
  expect(await summary()).toBeVisible();
});

test("the label progress view renders the normal read problem for an unavailable backend", async () => {
  server.use(http.get("/api/human/work/label-progress", () => HttpResponse.json({ code: "not_found", message: "Not found" }, { status: 404 })));
  renderApp("/work/labels?label_prefix=group%3A");
  expect(await screen.findByRole("alert")).toHaveTextContent("This item does not exist or is not available to you.");
  expect(screen.queryByRole("list", { name: "Label progress" })).toBeNull();
});

test("Find tasks accepts a plain label, an exact label and clearing without changing list state", async () => {
  enableAllProjects(); allProjectTasks(); progress();
  const reads = captureReads("/api/human/work/tasks");
  const { router } = renderApp("/work?view=list&state=completed");
  const input = await screen.findByRole("searchbox", { name: "Search tasks" });
  expect(screen.queryByRole("link", { name: "Label progress" })).toBeNull();
  await userEvent.type(input, "group:alpha{Enter}");
  await waitFor(() => expect(reads.at(-1)!.get("q")).toBe("group:alpha"));
  expect(within(await screen.findByRole("list", { name: "Tasks" })).getAllByRole("listitem")).toHaveLength(2);
  await userEvent.clear(input);
  await userEvent.type(input, "label:group:alpha{Enter}");
  await waitFor(() => expect(label(router)).toBe("group:alpha"));
  expect(new URLSearchParams(router.state.location.search).get("q")).toBeNull();
  expect(Object.fromEntries(reads.at(-1)!)).toMatchObject({ label: "group:alpha", state: "completed" });
  expect(await summary()).toHaveTextContent("2 of 5 tasks completed");
  expect(input).toHaveValue("label:group:alpha");
  await userEvent.clear(input);
  await waitFor(() => expect(label(router)).toBeNull());
  expect(router.state.location.search).toBe("?view=list&state=completed");
});

test("exact searches on the Gantt preserve scope and label progress through view switches", async () => {
  projectTasks(); progress();
  const path = `/api/human/projects/${project.id}/tasks`;
  const reads = captureReads(path);
  const totals = captureReads("/api/human/work/label-progress");
  const { router } = renderApp(`/work${scope}&view=gantt&state=active`);
  const input = await screen.findByRole("searchbox", { name: "Search tasks" });
  await userEvent.type(input, "label:group:alpha{Enter}");
  await waitFor(() => expect(reads.at(-1)!.get("label")).toBe("group:alpha"));
  expect(Object.fromEntries(totals.at(-1)!)).toEqual({ label: "group:alpha", project_id: project.id });
  expect(screen.getByRole("button", { name: "Gantt" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "List" }));
  expect(await screen.findByRole("list", { name: "Tasks" })).toHaveTextContent("Alpha");
  expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toMatchObject({
    label: "group:alpha", state: "active", scope: `project:${project.id}`, view: "list",
  });
  expect(screen.getByRole("searchbox", { name: "Search tasks" })).toHaveValue("label:group:alpha");
});

test.each([
  ["project", "list"], ["project", "gantt"],
  ["all", "list"], ["all", "gantt"],
] as const)("Find tasks preserves %s scope and filters in %s for text, plain labels, exact labels and clearing", async (scopeName, view) => {
  enableAllProjects(); projectTasks(); allProjectTasks(); progress();
  const reads = captureReads(scopeName === "all" && view === "list"
    ? "/api/human/work/tasks" : `/api/human/projects/${project.id}/tasks`);
  const totals = captureReads("/api/human/work/label-progress");
  const scopeValue = scopeName === "project" ? `project:${project.id}` : "all";
  const { router } = renderApp(`/work?scope=${scopeValue}&view=${view}&state=active`);
  if (scopeName === "all" && view === "gantt") {
    await userEvent.click(await screen.findByRole("button", { name: "Expand Contract fixture" }));
  }
  const input = await screen.findByRole("searchbox", { name: "Search tasks" });
  for (const term of ["Alpha", "group:alpha", "label:group:alpha"]) {
    await userEvent.clear(input);
    await userEvent.type(input, `${term}{Enter}`);
    const exact = term.startsWith("label:");
    await waitFor(() => expect(Object.fromEntries(reads.at(-1)!)).toMatchObject(
      exact ? { label: "group:alpha" } : { q: term }));
    expect(reads.at(-1)!.has(exact ? "q" : "label")).toBe(false);
    expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({
      scope: scopeValue, view, state: "active", ...(exact ? { label: "group:alpha" } : { q: term }),
    });
    expect(screen.getAllByRole("searchbox", { name: "Search tasks" })).toHaveLength(1);
    if (view === "list") {
      expect(await screen.findByRole("list", { name: "Tasks" })).toHaveTextContent("Alpha: active slice");
    } else {
      const tracks = await screen.findByRole("region", { name: "Scrollable dependency tracks" });
      expect(await within(tracks).findByRole("link", { name: /Alpha: active slice/ })).toHaveAttribute("data-search-match", "true");
    }
  }
  await waitFor(() => expect(Object.fromEntries(totals.at(-1)!)).toEqual({
    label: "group:alpha", ...(scopeName === "project" ? { project_id: project.id } : {}),
  }));
  await userEvent.clear(input);
  await waitFor(() => expect(router.state.location.search).toBe(`?scope=${encodeURIComponent(scopeValue)}&view=${view}&state=active`));
  expect(input).toHaveValue("");
  expect(screen.queryByRole("region", { name: "Label group:alpha" })).toBeNull();
});

test.each(["group:alpha", "label:group:alpha"])("all-project Running sends state together with Find tasks %s", async term => {
  enableAllProjects(); progress();
  const active = live.find(row => row.task_state === "active" && row.labels.includes("group:alpha"))!;
  server.use(http.get("/api/human/work/tasks", () => HttpResponse.json({
    contract: "human-work-task-list-1",
    items: [{ id: active.id, workspace_id: active.workspace_id, title: active.title,
      task_state: "active", state: "running", updated_at: "2026-12-01T00:00:00Z" }],
    projects: [project], unavailable_projects: 0, next_cursor: null,
  })));
  const reads = captureReads("/api/human/work/tasks");
  const { router } = renderApp("/work?scope=all&view=list&state=running");
  await userEvent.type(await screen.findByRole("searchbox", { name: "Search tasks" }), `${term}{Enter}`);
  await waitFor(() => expect(reads.map(params => Object.fromEntries(params))).toContainEqual({
    limit: "50", state: "running", sort: "readiness", ...(term.startsWith("label:") ? { label: "group:alpha" } : { q: term }),
  }));
  const list = await screen.findByRole("list", { name: "Tasks" });
  await waitFor(() => expect(list.querySelectorAll(":scope > li")).toHaveLength(1));
  expect(list).toHaveTextContent(active.title);
  expect(within(list).getByRole("img", { name: "Running" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Gantt" }));
  expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toMatchObject({ scope: "all", view: "gantt", state: "running" });
  await userEvent.click(screen.getByRole("button", { name: "List" }));
  expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({
    scope: "all", view: "list", state: "running", ...(term.startsWith("label:") ? { label: "group:alpha" } : { q: term }),
  });
  expect(await screen.findByRole("list", { name: "Tasks" })).toHaveTextContent(active.title);
});


test("project Running combines exact label search with server readiness", async () => {
  enableAllProjects();
  const active = live.find(row => row.task_state === "active" && row.labels.includes("group:alpha"))!;
  projectTasks({ running: active.id, executions: [{ task_id: active.id, attempt_id: task.data.id, session_id: project.id, status: "running" }] });
  progress();
  const reads = captureReads(`/api/human/projects/${project.id}/tasks`);
  const { router } = renderApp(`/work${scope}&view=list&state=running`);
  await userEvent.type(await screen.findByRole("searchbox", { name: "Search tasks" }), "label:group:alpha{Enter}");
  await waitFor(() => expect(reads.at(-1)!.get("label")).toBe("group:alpha"));
  const list = await screen.findByRole("list", { name: "Tasks" });
  await waitFor(() => expect(list.querySelectorAll(":scope > li")).toHaveLength(1));
  expect(list).toHaveTextContent(active.title);
  expect(within(list).getByRole("img", { name: "Running" })).toBeVisible();
  expect(new URLSearchParams(router.state.location.search).get("state")).toBe("running");
});

function durationHistory(label = "group:alpha", sampleCount = 3) {
  const samples = Array.from({ length: sampleCount }, (_, index) => ({
    task_id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, story_points: 2,
    started_at: `2026-12-0${index + 1}T00:00:00.000000Z`, completed_at: `2026-12-0${index + 1}T02:00:00.000000Z`,
    duration_seconds: 7200, active_seconds: 3600, reopened: false,
  }));
  return { contract: "human-work-label-durations-1", project_id: project.id, label,
    remaining: { tasks: 3, story_points: 5, unestimated_tasks: 1 }, completed: { measured: sampleCount }, samples };
}

test("selected label ETA stays visible beside authoritative progress, with sample basis and assumptions", async () => {
  projectTasks(); progress();
  const reads = captureReads("/api/human/work/label-durations");
  server.use(http.get("/api/human/work/label-durations", () => HttpResponse.json(durationHistory())));
  renderApp(`/work${scope}&view=list&label=group%3Aalpha`);
  const region = await summary();
  expect(await within(region).findByText("ETA: about 7 h remaining")).toBeVisible();
  expect(within(region).getByText(/Based on 3 completed tasks/)).toBeVisible();
  expect(region).toHaveTextContent("2026-12-01–2026-12-03 UTC · same label and project");
  expect(region).toHaveTextContent("Assumes 2 points each for 1 remaining unestimated task (historical median)");
  expect(region).toHaveTextContent("2 of 5 tasks completed");
  expect(Object.fromEntries(reads[0]!)).toEqual({ project_id: project.id, label: "group:alpha" });
  await userEvent.click(within(region).getByText(/2 of 5 tasks completed/, { selector: "summary" }));
  expect(within(region).getByRole("progressbar", { name: "complete by points" })).toHaveAttribute("aria-valuenow", String(alpha.groups[0]!.percent_complete.by_points));
  await userEvent.click(within(region).getByRole("button", { name: "Refresh progress" }));
  await waitFor(() => expect(reads.length).toBe(2));
});

test("without a selected label or single project no duration reads are issued", async () => {
  enableAllProjects(); allProjectTasks(); projectTasks(); progress();
  const reads = captureReads("/api/human/work/label-durations");
  const { router } = renderApp(`/work${scope}&view=list`);
  await screen.findByRole("list", { name: "Tasks" });
  expect(screen.queryByText(/ETA:/)).toBeNull();
  expect(reads).toHaveLength(0);
  await router.navigate("/work?view=list&label=group%3Aalpha");
  expect(await screen.findByText("ETA: not enough data — select a project")).toBeVisible();
  expect(reads).toHaveLength(0);
});

test("all done has an explicit zero without requiring history", async () => {
  projectTasks(); progress();
  server.use(http.get("/api/human/work/label-durations", () => HttpResponse.json({ ...durationHistory("group:alpha", 0),
    remaining: { tasks: 0, story_points: 0, unestimated_tasks: 0 } })));
  renderApp(`/work${scope}&view=list&label=group%3Aalpha`);
  expect(await screen.findByText("ETA: 0 — all done")).toBeVisible();
});

test("duration read problems preserve label progress and filtered rows and offer retry", async () => {
  projectTasks(); progress();
  renderApp(`/work${scope}&view=list&label=group%3Aalpha`);
  const region = await summary();
  expect(await within(region).findByText("ETA unavailable")).toBeVisible();
  expect(within(region).getByRole("alert")).toHaveTextContent("Couldn't load label time estimate");
  expect(region).toHaveTextContent("2 of 5 tasks completed");
  expect(await screen.findByRole("list", { name: "Tasks" })).toBeVisible();
  server.use(http.get("/api/human/work/label-durations", () => HttpResponse.json(durationHistory())));
  await userEvent.click(within(region).getByRole("button", { name: "Try again label time estimate" }));
  expect(await within(region).findByText("ETA: about 7 h remaining")).toBeVisible();
});

test("a duration response for a different label is a read problem", async () => {
  projectTasks(); progress();
  server.use(http.get("/api/human/work/label-durations", () => HttpResponse.json(durationHistory("group:beta"))));
  renderApp(`/work${scope}&view=list&label=group%3Aalpha`);
  expect(await screen.findByText(/can't read AQ's response for label time estimate/)).toBeVisible();
  expect(screen.queryByText(/ETA: about/)).toBeNull();
});

test("switching labels discards the previous ETA and scopes the next duration read", async () => {
  projectTasks(); progress(params => ({ ...alpha, groups: [{ ...alpha.groups[0]!, label: params.get("label")! }] }));
  const reads = captureReads("/api/human/work/label-durations");
  server.use(http.get("/api/human/work/label-durations", ({ request }) => {
    const label = new URL(request.url).searchParams.get("label")!;
    return HttpResponse.json({ ...durationHistory(label), remaining: { tasks: 3, story_points: label === "group:alpha" ? 5 : 10, unestimated_tasks: 1 } });
  }));
  const { router } = renderApp(`/work${scope}&view=list&label=group%3Aalpha`);
  expect(await screen.findByText("ETA: about 7 h remaining")).toBeVisible();
  await router.navigate(`/work${scope}&view=list&label=group%3Abeta`);
  expect(await screen.findByText("ETA: about 12 h remaining")).toBeVisible();
  expect(screen.queryByText("ETA: about 7 h remaining")).toBeNull();
  expect(reads.map(params => Object.fromEntries(params))).toEqual([
    { project_id: project.id, label: "group:alpha" }, { project_id: project.id, label: "group:beta" },
  ]);
});

const projectHistory = (sampleCount = 3) => ({ ...durationHistory("group:alpha", sampleCount),
  contract: "human-work-project-durations-1", label: undefined,
  remaining: { tasks: 100, story_points: 999, unestimated_tasks: 99 } });

test("insufficient label history falls back to exactly one project and keeps label remaining points", async () => {
  projectTasks(); progress();
  const reads = captureReads("/api/human/work/project-durations");
  server.use(
    http.get("/api/human/work/label-durations", () => HttpResponse.json(durationHistory("group:alpha", 2))),
    http.get("/api/human/work/project-durations", () => HttpResponse.json(projectHistory())),
  );
  renderApp(`/work${scope}&view=list&state=completed&q=Alpha&label=group%3Aalpha`);
  expect(await screen.findByText("ETA: about 7 h remaining")).toBeVisible();
  expect(screen.getByText(/Based on 3 completed tasks/)).toHaveTextContent("2026-12-01–2026-12-03 UTC · project-wide fallback");
  expect(reads.map(params => Object.fromEntries(params))).toEqual([{ project_id: project.id }]);
  expect(await summary()).toHaveTextContent("2 of 5 tasks completed");
});

test("no measurable label or project history shows a clear not-enough-data state", async () => {
  projectTasks(); progress();
  server.use(
    http.get("/api/human/work/label-durations", () => HttpResponse.json(durationHistory("group:alpha", 0))),
    http.get("/api/human/work/project-durations", () => HttpResponse.json(projectHistory(0))),
  );
  renderApp(`/work${scope}&view=list&label=group%3Aalpha`);
  expect(await screen.findByText("ETA: not enough data")).toBeVisible();
  expect(screen.getByText(/At least 3 completed tasks with points/)).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("an unavailable project fallback is a read problem, not an absence of history", async () => {
  projectTasks(); progress();
  server.use(
    http.get("/api/human/work/label-durations", () => HttpResponse.json(durationHistory("group:alpha", 0))),
    http.get("/api/human/work/project-durations", () => HttpResponse.json({ error: "identity_unavailable", message: "Graph read unavailable" }, { status: 503 })),
  );
  renderApp(`/work${scope}&view=list&label=group%3Aalpha`);
  expect(await screen.findByText("ETA unavailable")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load label time estimate");
  expect(screen.queryByText("ETA: not enough data")).toBeNull();
  expect(await screen.findByRole("list", { name: "Tasks" })).toBeVisible();
});

test.each([false, true])("usable label history or all done skips project fallback (all done: %s)", async done => {
  projectTasks(); progress();
  const reads = captureReads("/api/human/work/project-durations");
  server.use(http.get("/api/human/work/label-durations", () => HttpResponse.json({ ...durationHistory(),
    ...(done ? { remaining: { tasks: 0, story_points: 0, unestimated_tasks: 0 } } : {}) })));
  renderApp(`/work${scope}&view=list&label=group%3Aalpha`);
  expect(await screen.findByText(done ? "ETA: 0 — all done" : "ETA: about 7 h remaining")).toBeVisible();
  expect(reads).toHaveLength(0);
});
