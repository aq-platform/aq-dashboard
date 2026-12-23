import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import task from "../../../contracts/live/human-graph/examples/task.json";
import bootstrap from "../../../contracts/proposed/bootstrap.json";
import { handlersFor } from "../../mocks/handlers";
import { renderApp } from "../../test/renderApp";
import { adaptGraphPage } from "../../api/adapters/humanGraph";
import { adaptWorkTaskList } from "../../api/adapters/workTaskList";
import { type ListReason, OPEN_STATES, adaptListReadiness, adaptReadinessCounts } from "../../api/adapters/taskListReadiness";
import { WORK_STATE_FILTERS, WORK_STATE_LABEL, workStateFilter } from "./labels";
import { workListParams } from "./workListParams";
import { layoutGantt } from "./gantt/ganttLayout";

const states = [...OPEN_STATES, "completed", "canceled"] as const;
const rows = states.map((state, i) => ({ ...task.data, id: `00000000-0000-0000-0000-${String(100 + i).padStart(12, "0")}`,
  title: `Readiness ${state}`, labels: ["label-one"] as string[], task_state: state === "draft" || state === "completed" || state === "canceled" ? state : "active",
  ...(OPEN_STATES.includes(state as typeof OPEN_STATES[number]) ? { state } : {}),
  ...(state === "waiting" ? { reason: { code: "blockers_unsatisfied", count: 2 } } : state === "held" ? { reason: { code: "attempt_stopped_not_released" } } : {}),
}));
const integers = { ready: 1, running: 1, waiting: 1, held: 1, draft: 1, open: 5, complete: true };
const decimals = { ...Object.fromEntries(Object.entries(integers).map(([k, v]) => [k, typeof v === "number" ? String(v) : v])) };
// A selected state narrows server totals too. Only the separate unfiltered read
// can keep all six chip counts visible while changing the selection.
function countsFor(state: string | null, decimal: boolean) {
  if (!state) return decimal ? decimals : integers;
  return { ...Object.fromEntries(OPEN_STATES.map(key => [key, decimal ? String(Number(key === state)) : Number(key === state)])),
    open: decimal ? "1" : 1, complete: true };
}
const requests: URL[] = [];
const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => { server.resetHandlers(); requests.length = 0; localStorage.clear(); });
afterAll(() => server.close());
function install() {
  server.use(
    http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data,
      capabilities: [...bootstrap.data.capabilities.filter(c => !["human.work.tasks.read", "human.graph.read", "projects.read"].includes(c.name)), ...["human.work.tasks.read", "human.graph.read", "projects.read"].map(name => ({ name, version: "1", enabled: true }))] } })),
    http.get(`/api/human/projects/${task.project.id}/tasks`, ({ request }) => {
      const url = new URL(request.url); requests.push(url);
      const state = url.searchParams.get("state");
      const items = state ? rows.filter(row => row.state === state) : url.searchParams.get("sort") === "readiness" ? rows.slice(0, 5) : rows;
      return HttpResponse.json({ ...task, data: { items, executions: [], next_cursor: null, state_counts: countsFor(state, true) } });
    }),
    http.get("/api/human/work/tasks", ({ request }) => {
      const url = new URL(request.url); requests.push(url);
      const state = url.searchParams.get("state");
      const items = (state ? rows.filter(row => (row.state ?? row.task_state) === state) : url.searchParams.get("sort") === "readiness" ? rows.slice(0, 5) : rows)
        .map(row => ({ ...row, workspace_id: task.project.workspace_id }));
      return HttpResponse.json({ contract: "human-work-task-list-1", items, projects: items.length ? [task.project] : [], next_cursor: null, unavailable_projects: 0,
        state_counts: OPEN_STATES.includes(state as typeof OPEN_STATES[number]) ? countsFor(state, false) : integers });
    }),
    http.get(`/api/human/projects/${task.project.id}/tasks/:id/work`, ({ params }) => {
      const row = rows.find(row => row.id === params.id)!;
      return HttpResponse.json({ ...task, data: { task_id: row.id, task_state: row.task_state, version: row.version,
        readiness: { state: row.state ?? row.task_state, blockers: [], complete: true, reasons: [] }, parent: null, execution: null } });
    }),
    http.get(`/api/human/projects/${task.project.id}/tasks/:id`, ({ params }) => HttpResponse.json({ ...task, data: rows.find(row => row.id === params.id) })),
    http.get(`/api/human/projects/${task.project.id}/tasks/:id/graph`, ({ params }) => HttpResponse.json({ ...task,
      data: { root_id: params.id, nodes: rows.filter(row => row.id === params.id), edges: [], truncated: false } })),
  );
}

test("both task adapters preserve server readiness, reasons and count representations", () => {
  const page = adaptGraphPage({ ...task, data: { items: rows, next_cursor: null, state_counts: decimals } }, task.project.id, "task");
  expect(page.data.items[2]?.reason).toEqual({ code: "blockers_unsatisfied", count: 2 });
  expect(page.data.state_counts).toEqual({ ...integers, ready: "1", running: "1", waiting: "1", held: "1", draft: "1", open: "5" });
  const all = adaptWorkTaskList({ contract: "human-work-task-list-1", items: rows.map(row => ({ ...row, workspace_id: task.project.workspace_id })), projects: [task.project], unavailable_projects: 0, next_cursor: null, state_counts: integers });
  expect(all.items.map(row => row.state)).toEqual([...OPEN_STATES, undefined, undefined]);
  expect(all.state_counts).toEqual(page.data.state_counts);
  expect(() => adaptListReadiness({ state: "active" })).toThrow();
  expect(() => adaptListReadiness({ reason: { code: "blockers_unsatisfied", count: -1 } })).toThrow();
  expect(() => adaptReadinessCounts({ ...integers, open: 6 }, "all")).toThrow();
  expect(adaptReadinessCounts({ ...integers, complete: false }, "all")?.complete).toBe(false);
});

test("legacy Active links fall back to Open; project requests accept each filter without state=open or lifecycle history states", () => {
  expect(workStateFilter("active")).toBe("open");
  expect(workStateFilter("completed")).toBe("completed");
  for (const state of WORK_STATE_FILTERS) {
    const params = workListParams(state, "needle", "label-one", 25);
    expect(params.get("q")).toBe("needle"); expect(params.get("label")).toBe("label-one");
    expect(params.get("state")).toBe(OPEN_STATES.includes(state as typeof OPEN_STATES[number]) ? state : null);
    expect(params.get("sort")).toBe(["all", "completed", "canceled"].includes(state) ? null : "readiness");
  }
});

for (const scope of ["project", "all"] as const) {
  test(`${scope} list: every chip filters, counts retain scope, search and label, and keyboard selection survives Gantt switching`, async () => {
    install();
    // The label is present in each returned row, as the project adapter requires.
    rows.forEach(row => { row.labels = ["label-one"]; });
    const query = `view=list&q=Readiness&label=label-one${scope === "project" ? `&scope=project:${task.project.id}` : ""}`;
    const { router } = renderApp(`/work?${query}`);
    await screen.findByRole("list", { name: "Tasks" });
    const group = screen.getByRole("group", { name: "Task state" });
    expect(within(group).queryByRole("button", { name: /Active/ })).toBeNull();
    screen.getByRole("searchbox", { name: "Search tasks" }).focus();
    for (const state of WORK_STATE_FILTERS) {
      const name = WORK_STATE_LABEL[state] + (state === "open" ? " 5" : OPEN_STATES.includes(state as typeof OPEN_STATES[number]) ? " 1" : "");
      const chip = await within(group).findByRole("button", { name });
      await userEvent.tab();
      expect(chip).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(chip).toHaveAttribute("aria-pressed", "true"));
      const list = await screen.findByRole("list", { name: "Tasks" });
      await waitFor(() => expect(list.children).toHaveLength(state === "open" ? 5 : state === "all" ? 7 : 1));
      if (state === "waiting") expect(list).toHaveTextContent("Waiting on 2 prerequisites");
      if (state === "held") expect(list).toHaveTextContent("stopped attempt not released");
    }
    await userEvent.click(within(group).getByRole("button", { name: "Ready 1" }));
    await userEvent.click(screen.getByRole("button", { name: "Gantt" }));
    expect(new URLSearchParams(router.state.location.search).get("state")).toBe("ready");
    expect(await screen.findByRole("button", { name: "Ready 1" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "List" }));
    expect(await screen.findByRole("button", { name: "Ready 1" })).toHaveAttribute("aria-pressed", "true");
    expect(requests.every(url => url.searchParams.get("q") === "Readiness" && url.searchParams.get("label") === "label-one")).toBe(true);
    expect(requests.some(url => url.searchParams.get("sort") === "readiness" && !url.searchParams.has("state"))).toBe(true);
    expect(requests.some(url => url.searchParams.get("state") === "open")).toBe(false);
    await act(() => router.navigate(`/work?${query}&state=active`));
    expect(await screen.findByRole("button", { name: "Open 5" })).toHaveAttribute("aria-pressed", "true");
  });
}

test("Gantt Ready has its own status and priority even when dependency order differs", () => {
  const tasks = [...OPEN_STATES].reverse().map(status => ({ id: status, title: status, status, storyPoints: 1 }));
  const layout = layoutGantt([{ project: { id: "p", label: "P" }, tasks, dependencies: [{ id: "edge", source: "held", target: "ready" }], partial: false, read: 5, continuation: null }], false, "");
  expect(layout.tasks.map(row => row.status)).toEqual(OPEN_STATES);
  expect(layout.tasks[0]?.start).toBe(1);
});

for (const state of OPEN_STATES) {
  test(`${state} agrees between list row, Gantt bar and inspector`, async () => {
    install();
    const row = rows.find(row => row.state === state)!;
    const { router } = renderApp(`/work/${row.id}?scope=project:${task.project.id}&view=list&state=${state}`);
    const list = await screen.findByRole("list", { name: "Tasks" });
    expect(within(list).getByRole("img", { name: WORK_STATE_LABEL[state] })).toBeVisible();
    await waitFor(() => expect(document.querySelector("[data-task-status]")).toHaveAttribute("data-status", state));
    await act(() => router.navigate(`/work/${row.id}?scope=project:${task.project.id}&view=gantt&state=${state}`));
    await waitFor(() => expect(document.querySelector(`[data-task-id="${row.id}"]`)).toHaveAttribute("data-status", state));
    expect(document.querySelector("[data-task-status]")).toHaveAttribute("data-status", state);
  });
}

for (const scope of ["project", "all"] as const) {
  test(`${scope} Gantt applies every shared filter and preserves ready-first ordering`, async () => {
    install();
    const base = `view=gantt${scope === "project" ? `&scope=project:${task.project.id}` : ""}`;
    const { router } = renderApp(`/work?${base}`);
    if (scope === "all") {
      await userEvent.click(await screen.findByRole("button", { name: "Expand Contract fixture" }));
    }
    for (const state of WORK_STATE_FILTERS) {
      await act(() => router.navigate(`/work?${base}&state=${state}`));
      const expected = state === "open" ? [...OPEN_STATES] : state === "all" ? [...states] : [state];
      await waitFor(() => expect([...document.querySelectorAll("[data-task-id]")].map(row => row.getAttribute("data-status"))).toEqual(expected));
    }
  });
}

for (const history of ["completed", "canceled"] as const) {
  test(`project list ${history} history pages without state or readiness sort and keeps q and label on every page`, async () => {
    install();
    rows.forEach(row => { row.labels = ["label-one"]; });
    const target = rows.find(row => row.task_state === history)!;
    const open = rows.filter(row => row.task_state === "active");
    const pages: Record<string, { items: typeof rows; next_cursor: string | null }> = {
      first: { items: open, next_cursor: "page-2" }, "page-2": { items: [target], next_cursor: null },
    };
    server.use(http.get(`/api/human/projects/${task.project.id}/tasks`, ({ request }) => {
      const url = new URL(request.url); requests.push(url);
      // The project endpoint rejects lifecycle states, as the server does.
      if (url.searchParams.has("state") && !OPEN_STATES.includes(url.searchParams.get("state") as typeof OPEN_STATES[number]))
        return HttpResponse.json({ code: "invalid_request" }, { status: 400 });
      const page = pages[url.searchParams.get("cursor") ?? "first"]!;
      return HttpResponse.json({ ...task, data: { ...page, executions: [], state_counts: decimals } });
    }));
    renderApp(`/work?view=list&q=Readiness&label=label-one&scope=project:${task.project.id}&state=${history}`);
    const group = await screen.findByRole("group", { name: "Task state" });
    expect(within(group).getByRole("button", { name: WORK_STATE_LABEL[history] })).toHaveAttribute("aria-pressed", "true");
    // The first page holds only open tasks: none is shown as history, and the next page stays reachable.
    await userEvent.click(await screen.findByRole("button", { name: "Load more tasks" }));
    const list = await screen.findByRole("list", { name: "Tasks" });
    await waitFor(() => expect(list.children).toHaveLength(1));
    expect(within(list).getByRole("link", { name: new RegExp(target.title) })).toBeInTheDocument();
    const listReads = requests.filter(url => url.pathname.endsWith("/tasks"));
    expect(listReads.map(url => url.searchParams.get("cursor"))).toEqual(expect.arrayContaining([null, "page-2"]));
    for (const url of listReads) {
      expect(url.searchParams.get("q")).toBe("Readiness"); expect(url.searchParams.get("label")).toBe("label-one");
      expect(url.searchParams.has("state") && !OPEN_STATES.includes(url.searchParams.get("state") as typeof OPEN_STATES[number])).toBe(false);
    }
    expect(listReads.filter(url => url.searchParams.get("sort") === "readiness" && url.searchParams.has("cursor"))).toHaveLength(0);
  });
}

for (const scope of ["project", "all"] as const) {
  test(`${scope} list and Gantt follow awaiting, queued, failed and expired server reasons`, async () => {
    install();
    const row = rows.find(row => row.state === "held")! as (typeof rows)[number] & { reason?: ListReason };
    const previous = row.reason;
    const { router, queryClient } = renderApp(`/work?view=list&state=held${scope === "project" ? `&scope=project:${task.project.id}` : ""}`);
    try {
      for (const [code, expiry, expected, label] of [
        ["awaiting_checks", Date.now() + 60_000, "awaiting_checks", "Awaiting checks"],
        ["merge_queued", Date.now() + 60_000, "merge_queued", "In merge queue"],
        ["task_held", undefined, "held", "Held"],
        ["awaiting_checks", Date.now() - 1, "held", "Held"],
      ] as const) {
        row.reason = { code, valid_until_ms: expiry, ...(code === "task_held" ? { hold_reason: "checks_failed" } : {}) };
        await act(() => queryClient.invalidateQueries({ predicate: query => ["human-graph-list", "all-project-work", "human-graph-gantt"].includes(String(query.queryKey[4])) }));
        await act(() => router.navigate(`/work?view=gantt&state=held${scope === "project" ? `&scope=project:${task.project.id}` : ""}`));
        if (scope === "all") {
          const toggle = await screen.findByRole("button", { name: /^(Expand|Collapse) Contract fixture$/ });
          if (toggle.getAttribute("aria-expanded") === "false") await userEvent.click(toggle);
        }
        await waitFor(() => expect(document.querySelector(`[data-task-id="${row.id}"]`)).toHaveAttribute("data-status", expected));
        await act(() => router.navigate(`/work?view=list&state=held${scope === "project" ? `&scope=project:${task.project.id}` : ""}`));
        const list = await screen.findByRole("list", { name: "Tasks" });
        await waitFor(() => expect(within(list).getByRole("img", { name: label })).toBeVisible());
        if (code === "task_held") expect(list).toHaveTextContent("checks failed");
        expect(screen.getByRole("list", { name: "Delivery status legend" })).toHaveTextContent("Awaiting checks");
      }
    } finally { row.reason = previous; }
  });
}
