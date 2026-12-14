import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import task from "../../../../contracts/live/human-graph/examples/task.json";
import bootstrap from "../../../../contracts/proposed/bootstrap.json";
import { CROSS_DEPENDENCIES, type Dependency, type Operation } from "../../../api/crossProjectDependencies";
import { handlersFor } from "../../../mocks/handlers";
import { workspaceHome, workspaceTask, workspaceTarget } from "../../../mocks/taskWorkspaceResources";
import { SECTIONS_KEY } from "./sections";
import { renderApp } from "../../../test/renderApp";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => { server.resetHandlers(); localStorage.clear(); });
afterAll(() => server.close());

const url = `/work/${workspaceTask}?scope=project:${workspaceHome.id}&view=list`;
const path = `/api/human/projects/${workspaceHome.id}/tasks/${workspaceTask}/cross-project-dependencies`;
const other = {
  project_id: workspaceTarget.id, project_name: workspaceTarget.label, task_id: task.data.id,
  title: "Fixture prerequisite", enabled: true, task_state: "active" as const,
};
const edge: Dependency = { edge_id: "00000000-0000-0000-0000-000000000088", direction: "incoming", satisfied: false, other };
function result(items: Dependency[], version = "1", next_cursor: string | null = null) {
  return HttpResponse.json({ task_id: workspaceTask, version, can_add: true, items, next_cursor });
}
function prepare() {
  localStorage.setItem(SECTIONS_KEY, JSON.stringify({ attempts: false, results: false, comments: false }));
  server.use(...handlersFor("workspace-resources", { fixtures: true }));
  const names = ["projects.read", "human.graph.read", CROSS_DEPENDENCIES];
  const capabilities = [...bootstrap.data.capabilities.filter(c => !names.includes(c.name)), ...names.map(name => ({ name, version: "1", enabled: true }))];
  server.use(
    http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data, capabilities } })),
    http.get(`/api/human/projects/${other.project_id}/tasks`, () => HttpResponse.json({
      ...task, project: { ...task.project, id: other.project_id, name: other.project_name },
      data: { items: [{ ...task.data, title: other.title }, { ...task.data, id: edge.edge_id, task_state: "canceled", title: "Canceled prerequisite" }], next_cursor: null },
    })),
  );
}

async function remove(name: string) {
  await userEvent.click(await screen.findByRole("button", { name: `Remove blocker ${name}` }));
  await userEvent.click(screen.getByRole("button", { name: "Remove blocker" }));
}

test("project picker excludes the current project and adds and removes an exact, versioned prerequisite", async () => {
  prepare();
  const writes: Operation[] = [];
  server.use(
    http.get(path, () => result(writes.length === 1 ? [edge] : [], String(1 + writes.length))),
    http.post(path, async ({ request }) => {
      if (request.headers.get("X-AQ-Request") !== "1") return new HttpResponse(null, { status: 403 });
      writes.push(await request.json() as Operation);
      return HttpResponse.json({ edge_id: edge.edge_id, version: String(1 + writes.length) });
    }),
  );
  renderApp(url);
  await screen.findByText("Cross-project dependencies");
  await userEvent.click(await screen.findByRole("button", { name: "Add blocker" }));
  const projects = await screen.findByLabelText("Prerequisite project");
  expect(within(projects).queryByRole("option", { name: workspaceHome.label })).toBeNull();
  await userEvent.selectOptions(projects, other.project_id);
  const option = await screen.findByRole("option", { name: /Fixture prerequisite/ });
  expect(screen.queryByRole("option", { name: /Canceled prerequisite/ })).toBeNull();
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Prerequisite" }), option);
  await userEvent.click(screen.getByRole("button", { name: "Add dependency" }));
  expect(await screen.findByText("Dependency added.")).toBeVisible();
  const link = screen.getByRole("link", { name: "Fixture library · Fixture prerequisite" });
  expect(link).toHaveAttribute("href", `/work/${other.task_id}?scope=project%3A${other.project_id}&view=list`);
  await remove(other.title);
  expect(await screen.findByText("Dependency removed.")).toBeVisible();
  expect(screen.queryByRole("list", { name: "Cross-project dependencies" })).toBeNull();
  expect(writes).toEqual([
    { action: "add", operation_id: expect.any(String), expected_version: "1", blocker_project_id: other.project_id, blocker_id: other.task_id },
    { action: "remove", operation_id: expect.any(String), expected_version: "2", edge_id: edge.edge_id },
  ]);
  expect(writes[0]!.operation_id).not.toBe(writes[1]!.operation_id);
});

test("a stopped or unavailable endpoint does not leak a link, only incoming blockers can be removed", async () => {
  prepare();
  server.use(http.get(path, ({ request }) => new URL(request.url).searchParams.get("cursor") === edge.edge_id
    ? result([{ ...edge, edge_id: other.task_id, direction: "outgoing", other: { ...other, enabled: false } }])
    : result([{ ...edge, other: null }], "1", edge.edge_id)));
  renderApp(url);
  await screen.findByText("Cross-project dependencies");
  await userEvent.click(await screen.findByRole("button", { name: "Load more dependencies" }));
  const list = within(screen.getByRole("list", { name: "Cross-project dependencies" }));
  expect(await list.findByText(/project stopped/)).toBeVisible();
  expect(list.getByText("Task unavailable")).toBeVisible();
  expect(list.getAllByRole("button")).toHaveLength(1);
  expect(list.queryByRole("link")).toBeNull();
});

test("a lost reply retries the identical operation, then a conflict refreshes before a new change", async () => {
  prepare();
  const requests: string[] = [];
  server.use(
    http.get(path, () => result([{ ...edge, other: null }], requests.length ? "7" : "5")),
    http.post(path, async ({ request }) => {
      requests.push(await request.text());
      if (requests.length === 1) return new HttpResponse(null, { status: 503 });
      return HttpResponse.json({ error: "conflict", message: "A dependency cycle was refused." }, { status: 409 });
    }),
  );
  renderApp(url);
  await remove("unavailable task");
  await userEvent.click(await screen.findByRole("button", { name: "Retry request" }));
  expect(await screen.findByText("A dependency cycle was refused.")).toBeVisible();
  expect(requests[1]).toEqual(requests[0]);
  expect(JSON.parse(requests[1]!).expected_version).toBe("5");
  await remove("unavailable task");
  await screen.findByText("A dependency cycle was refused.");
  expect(JSON.parse(requests[2]!).expected_version).toBe("7");
});

test("a wrong task identity is refused and older servers keep their local dependencies", async () => {
  prepare();
  server.use(http.get(path, () => HttpResponse.json({ task_id: other.task_id, version: "1", can_add: true, items: [edge], next_cursor: null })));
  const app = renderApp(url);
  await screen.findByText("Cross-project dependencies");
  expect(await screen.findByText(/can.t read AQ.s response for cross-project dependencies/)).toBeVisible();
  expect(screen.queryByText(/Fixture library · Fixture prerequisite/)).toBeNull();
  app.unmount();
  server.resetHandlers(...handlersFor("default", { fixtures: true }));
  renderApp(url);
  expect(await screen.findByRole("button", { name: "Dependencies and hierarchy" })).toBeVisible();
  expect(screen.queryByText("Cross-project dependencies")).toBeNull();
});
