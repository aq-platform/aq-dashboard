import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { setupServer } from "msw/node";
import type { SwarmView } from "../../api/adapters/swarm";
import { handlersFor } from "../../mocks/handlers";
import { SWARM_MOCKUP } from "../../mocks/swarm";
import { renderApp } from "../../test/renderApp";
import { runningOnly } from "../work/gantt/DependencyGantt";
import type { GanttSnapshot } from "../work/gantt/ganttData";
import { runningTasks } from "./RunningTasks";

const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => { server.resetHandlers(); localStorage.clear(); });
afterAll(() => server.close());

type Agent = SwarmView["machines"][number]["nodes"][number]["agents"][number];
const NOW = "2026-12-16T12:00:00.000Z";
const agent = (n: number, extra: Partial<Agent> = {}): Agent => ({
  sessionId: `s${n}`, attemptId: `a${n}`, task: { id: `t${n}`, title: `Task ${n}` }, project: { id: n % 2 ? "p1" : "p2", label: n % 2 ? "One" : "Two" },
  provider: null, model: null, harness: null, intelligenceClass: null, terminalId: null, startedAt: `2026-12-16T11:${String(50 - n).padStart(2, "0")}:00.000Z`, ...extra,
});
const swarm = (agents: Agent[]): SwarmView => ({
  serverTime: NOW, server: { version: "1", sourceRevision: "r", runningAgents: agents.length, ownerAvailability: null },
  machines: [{ id: "m", label: "m", kind: "local", state: "online", holding: [], lastSeenAt: null, load: null, hardware: null, agentMax: null, cost: null, control: null, controlUnrecognised: false,
    nodes: [{ id: "n", name: "worker-1", health: "online", service: "running", serviceSince: null, backendKind: null, workerVersion: "1", sandboxTemplates: [], agentChannel: "ready", lastSeenAt: null,
      slots: { total: 4, occupied: agents.length, idle: 0 }, holding: [], agents }] }],
  waiting: { reasons: [], agents: [{ taskId: "held", title: "Held task", project: { id: "p1", label: "One" }, provider: null, intelligenceClass: null, reasons: [], since: null }] },
} as unknown as SwarmView);

test("running tasks are started attempts only; starting, taskless and waiting work are not running", () => {
  const rows = runningTasks(swarm([
    agent(1, { lastOutputAt: "2026-12-16T11:59:00.000Z", routingProfile: { id: "r", displayName: "Deep route" } }),
    agent(2),
    agent(3, { startedAt: null }),
    agent(4, { phase: "starting" }),
    agent(5, { task: null }),
  ]));
  expect(rows.map(row => row.task.id)).toEqual(["t2", "t1"]);
  expect(rows.find(row => row.task.id === "held")).toBeUndefined();
  expect(rows[1]).toMatchObject({ worker: "worker-1", route: "Deep route", lastOutputAt: "2026-12-16T11:59:00.000Z" });
  expect(runningTasks(swarm([agent(1), agent(2)]), "p2").map(row => row.task.id)).toEqual(["t2"]);
});

test("the gantt focus keeps running tasks and the edges between them", () => {
  const snapshot = (id: string, statuses: string[], more = false): GanttSnapshot => ({
    project: { id, label: id }, partial: false, read: statuses.length, continuation: more ? { pages: [], cursor: "c" } : null,
    tasks: statuses.map((status, i) => ({ id: `${id}${i}`, title: `${id}${i}`, status: status as GanttSnapshot["tasks"][number]["status"], storyPoints: 1 })),
    dependencies: [{ id: "e1", source: `${id}0`, target: `${id}1` }, { id: "e2", source: `${id}0`, target: `${id}2` }],
  });
  const focused = runningOnly([snapshot("a", ["running", "running", "held"]), snapshot("b", ["held", "waiting", "active"]), snapshot("c", ["draft"], true)]);
  expect(focused.map(s => s.project.id)).toEqual(["a", "c"]);
  expect(focused[0]!.tasks.map(t => t.id)).toEqual(["a0", "a1"]);
  expect(focused[0]!.dependencies.map(e => e.id)).toEqual(["e1"]);
  expect(focused[1]!.tasks).toEqual([]);
});

test("Work in motion lists running tasks above the tracks, not waiting work", async () => {
  renderApp("/overview");
  const list = await screen.findByRole("list", { name: "Running tasks" });
  const rows = within(list).getAllByRole("listitem");
  expect(rows).toHaveLength(SWARM_MOCKUP.machines.flatMap(m => m.nodes.flatMap(n => n.agents)).length);
  const first = SWARM_MOCKUP.machines[0]!.nodes[0]!.agents[0]!;
  const row = rows.find(r => r.textContent?.includes(first.task!.title))!;
  expect(within(row).getByRole("link", { name: first.task!.title })).toHaveAttribute("href", expect.stringContaining(`/work/${first.task!.id}`));
  expect(row).toHaveTextContent(first.project.label);
  expect(row).toHaveTextContent("running 12m");
  expect(row).toHaveTextContent("activity not reported");
  expect(row).toHaveTextContent("local-1");
  expect(list).not.toHaveTextContent("Fix flaky host-cancel test");
  // The list sits above the dependency tracks.
  const tracks = await screen.findByRole("region", { name: "Scrollable dependency tracks" });
  expect(list.compareDocumentPosition(tracks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("Work in motion says when nothing is running", async () => {
  server.use(...handlersFor("empty"));
  renderApp("/overview");
  const motion = await screen.findByRole("region", { name: "Work in motion" });
  expect(await within(motion).findByText("No tasks are running right now.")).toBeVisible();
  expect(within(motion).queryByRole("list", { name: "Running tasks" })).toBeNull();
});

test("the gantt shows running work by default and held work behind a toggle", async () => {
  renderApp("/overview");
  const tracks = await screen.findByRole("region", { name: "Scrollable dependency tracks" });
  await userEvent.click(within(tracks).getByRole("button", { name: "Expand Contract fixture" }));
  await within(tracks).findByRole("link", { name: /Replay reconciliation/ });
  expect(within(tracks).queryByRole("link", { name: /Approve recovery plan/ })).toBeNull();
  const toggle = screen.getByRole("button", { name: /Show held work \(\d+\)/ });
  expect(toggle).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(toggle);
  await waitFor(() => expect(within(screen.getByRole("region", { name: "Scrollable dependency tracks" })).getByRole("link", { name: /Approve recovery plan/ })).toBeInTheDocument());
  expect(screen.getByRole("button", { name: "Hide held work" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "Hide held work" }));
  await waitFor(() => expect(within(screen.getByRole("region", { name: "Scrollable dependency tracks" })).queryByRole("link", { name: /Approve recovery plan/ })).toBeNull());
});
