import { readFileSync } from "node:fs";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router";
import { setupServer } from "msw/node";
import type { Bootstrap } from "../../api/wire/proposed";
import type { SwarmView } from "../../api/adapters/swarm";
import { envelope, handlersFor } from "../../mocks/handlers";
import { SERVER_TIME } from "../../mocks/inspectionData";
import { scenario } from "../../mocks/scenarios";
import { SWARM_MOCKUP } from "../../mocks/swarm";
import { renderApp } from "../../test/renderApp";
<<<<<<< HEAD
import { AgentSlotCard, SwarmTime } from "../agents/swarm/AgentSlotCard";
import { runningOnly } from "../work/gantt/DependencyGantt";
import type { GanttSnapshot } from "../work/gantt/ganttData";
=======
>>>>>>> refs/remotes/central/main
import { runningTasks } from "./RunningTasks";

const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => { vi.useRealTimers(); server.resetHandlers(); localStorage.clear(); });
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

<<<<<<< HEAD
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

test("Work in motion renders running tasks as slot-style cards without node info above the tracks", async () => {
=======
test("Work in motion lists running tasks above the tracks, not waiting work", async () => {
>>>>>>> refs/remotes/central/main
  renderApp("/overview");
  const list = await screen.findByRole("list", { name: "Running tasks" });
  const rows = within(list).getAllByRole("listitem");
  expect(rows).toHaveLength(SWARM_MOCKUP.machines.flatMap(m => m.nodes.flatMap(n => n.agents)).length);
  const first = SWARM_MOCKUP.machines[0]!.nodes[0]!.agents[0]!;
  const row = rows.find(r => r.textContent?.includes(first.task!.title))!;
  const link = within(row).getByRole("link", { name: new RegExp(first.task!.title) });
  expect(link).toHaveAttribute("href", expect.stringContaining(`/work/${first.task!.id}`));
  expect(link).toHaveAttribute("data-kind", "agent");
  expect(link).toHaveAttribute("data-level", "standard");
  expect(link).toHaveAttribute("data-phase", "running");
  expect(link).toHaveAttribute("data-provider", first.provider);
  expect(link.querySelector('[data-part="title"]')).toHaveTextContent(first.task!.title);
  expect(link.querySelector("[data-clock]")).toHaveAttribute("data-clock", "12:00");
  expect(link).toHaveTextContent(first.model!);
  expect(row).not.toHaveTextContent("local-1");
  expect(row).not.toHaveTextContent("desktop");
  expect(row).not.toHaveTextContent(/Slot \d+|No slot/);
  expect(list).not.toHaveTextContent("Fix flaky host-cancel test");
  // The list sits above the dependency tracks.
  const tracks = await screen.findByRole("region", { name: "Scrollable dependency tracks" });
  expect(list.compareDocumentPosition(tracks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("Overview running task cards tick their elapsed timer live each second", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  renderApp("/overview");
  const list = await screen.findByRole("list", { name: "Running tasks" });
  const first = SWARM_MOCKUP.machines[0]!.nodes[0]!.agents[0]!;
  const card = within(list).getByRole("link", { name: new RegExp(first.task!.title) });
  const clock = () => card.querySelector("[data-clock]")!.getAttribute("data-clock");
  expect(clock()).toBe("12:00");
  act(() => { vi.advanceTimersByTime(5_000); });
  expect(clock()).toBe("12:05");
});

test("shared AgentSlotCard hides slot/node info when showNodeInfo is false while keeping card styling and timer", () => {
  const startedAt = new Date(Date.parse(SERVER_TIME) - 63_000).toISOString();
  const card = {
    title: "Write an architecture overview",
    who: "writer · Complex, low",
    what: "claude-opus-5-5 · low effort",
    phase: "finishing" as const,
    startedAt,
    level: "complex" as const,
  };
  const { rerender } = render(
    <MemoryRouter>
      <SwarmTime.Provider value={SERVER_TIME}>
        <AgentSlotCard agent={card} provider="anthropic" slot={2} over={false} showNodeInfo asButton />
      </SwarmTime.Provider>
    </MemoryRouter>,
  );
  const treeButton = screen.getByRole("button");
  expect(treeButton).toHaveTextContent("Slot 2");
  expect(treeButton).toHaveTextContent("Finishing");
  expect(treeButton.querySelector("[data-clock]")).toHaveAttribute("data-clock", "1:03");

  rerender(
    <MemoryRouter>
      <SwarmTime.Provider value={SERVER_TIME}>
        <AgentSlotCard agent={card} provider="anthropic" slot={2} over showNodeInfo={false} to="/work/t1" />
      </SwarmTime.Provider>
    </MemoryRouter>,
  );
  const overviewLink = screen.getByRole("link");
  expect(overviewLink).toHaveAttribute("href", "/work/t1");
  expect(overviewLink).toHaveAttribute("data-kind", "agent");
  expect(overviewLink).toHaveAttribute("data-level", "complex");
  expect(overviewLink).toHaveAttribute("data-phase", "finishing");
  expect(overviewLink).toHaveAttribute("data-provider", "anthropic");
  expect(overviewLink).not.toHaveAttribute("data-over");
  expect(overviewLink).toHaveTextContent("Write an architecture overview");
  expect(overviewLink).toHaveTextContent("writer · Complex, low");
  expect(overviewLink).toHaveTextContent("Finishing");
  expect(overviewLink).toHaveTextContent("claude-opus-5-5 · low effort");
  expect(overviewLink).not.toHaveTextContent(/Slot 2|No slot/);
  expect(overviewLink.querySelector("[data-clock]")).toHaveAttribute("data-clock", "1:03");
});

test("Overview running task cards render without a link when tasks.read is disabled and use a responsive grid", async () => {
  const base = scenario("default").bootstrap;
  const bootstrap: Bootstrap = {
    ...base,
    capabilities: base.capabilities.map(c => (c.name === "tasks.read" ? { ...c, enabled: false, reason: "Hidden" } : c)),
  };
  server.use(http.get("/api/v1/bootstrap", () => HttpResponse.json(envelope(bootstrap))));
  renderApp("/overview");
  const list = await screen.findByRole("list", { name: "Running tasks" });
  const first = SWARM_MOCKUP.machines[0]!.nodes[0]!.agents[0]!;
  const card = within(list).getByText(first.task!.title).closest("[data-kind='agent']")!;
  expect(card.tagName).toBe("DIV");
  expect(within(list).queryByRole("link")).toBeNull();
  expect(card.querySelector("[data-clock]")).toHaveAttribute("data-clock", "12:00");
  expect(card).not.toHaveTextContent(/local-1|Slot \d+|No slot/);
  const css = readFileSync("src/features/overview/Overview.module.css", "utf8");
  expect(css).toMatch(/\.runningGrid\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(min\(264px,\s*100%\),\s*1fr\)\)/);
});

test("Work in motion says when nothing is running", async () => {
  server.use(...handlersFor("empty"));
  renderApp("/overview");
  const motion = await screen.findByRole("region", { name: "Work in motion" });
  expect(await within(motion).findByText("No tasks are running right now.")).toBeVisible();
  expect(within(motion).queryByRole("list", { name: "Running tasks" })).toBeNull();
});

test("the gantt shows running work by default and unrelated work behind a toggle", async () => {
  renderApp("/overview");
  const tracks = await screen.findByRole("region", { name: "Scrollable dependency tracks" });
  await userEvent.click(within(tracks).getByRole("button", { name: "Expand Contract fixture" }));
  await within(tracks).findByRole("link", { name: /Replay reconciliation/ });
  expect(within(tracks).queryByRole("link", { name: /Approve recovery plan/ })).toBeNull();
  const toggle = screen.getByRole("button", { name: /Show other work \(\d+\)/ });
  expect(toggle).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(toggle);
  await waitFor(() => expect(within(screen.getByRole("region", { name: "Scrollable dependency tracks" })).getByRole("link", { name: /Approve recovery plan/ })).toBeInTheDocument());
  expect(screen.getByRole("button", { name: "Hide other work" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "Hide other work" }));
  await waitFor(() => expect(within(screen.getByRole("region", { name: "Scrollable dependency tracks" })).queryByRole("link", { name: /Approve recovery plan/ })).toBeNull());
});
