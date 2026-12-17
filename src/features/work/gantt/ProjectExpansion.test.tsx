import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { vi } from "vitest";
import { DependencyGantt } from "./DependencyGantt";
import { apiGet } from "../../../api/client";
import { readSupervisors } from "../../../api/supervisors";
import { graphEnvelope, graphId, graphNode } from "../../../test/humanGraph";
import { projectRecord } from "../../../test/projectBindings";
import fleet from "../../../../contracts/live/supervisors/list.example.json";

const projects = ["Running", "Stopped", "Disabled", "No supervisor"].map((label, i) => ({ id: graphId(i + 1), label }));
vi.mock("../../../app/useProjects", () => ({
  useProjectsCapability: () => ({ enabled: true }),
  useProjects: () => ({ data: { view: projects }, dataUpdatedAt: 1, isError: false }),
}));
vi.mock("../../../app/session", async original => ({
  ...await original<typeof import("../../../app/session")>(),
  useSession: () => ({
    bootstrap: { capability: () => ({ enabled: true }) },
    queryContext: { principalId: "owner", authorizationRevision: "1", contractVersion: "1" },
  }),
}));
vi.mock("../../../api/client", async original => ({ ...await original<typeof import("../../../api/client")>(), apiGet: vi.fn() }));
vi.mock("../../../api/supervisors", async original => ({ ...await original<typeof import("../../../api/supervisors")>(), readSupervisors: vi.fn() }));

let client: QueryClient;
let hold: string | undefined;
let release: (() => void) | undefined;
let aborted = false;
const taskReads = (project: string) => vi.mocked(apiGet).mock.calls.filter(([path]) => path.includes(`/projects/${project}/`));
function show(focusRunning = false) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter><DependencyGantt focusRunning={focusRunning} /></MemoryRouter></QueryClientProvider>);
}
const toggle = (name: string, expanded: boolean) => screen.getByRole("button", { name: `${expanded ? "Collapse" : "Expand"} ${name}` });
const task = (name: string) => screen.queryByRole("link", { name: new RegExp(`${name} task`) });

beforeEach(() => {
  localStorage.clear();
  hold = undefined; release = undefined; aborted = false;
  vi.mocked(readSupervisors).mockResolvedValue({ ...fleet, supervisors: projects.slice(0, 3).map((project, i) => ({
    ...fleet.supervisors[0]!, project_id: project.id, enabled: i !== 1, phase: i === 1 ? "stopped" as const : "running" as const,
  })) } as Awaited<ReturnType<typeof readSupervisors>>);
  vi.mocked(apiGet).mockReset().mockImplementation(async (path, signal) => {
    if (path.startsWith("/api/projects?")) return {
      items: projects.map((_, i) => {
        const record = projectRecord(i + 1);
        record.binding.enabled = i !== 2;
        return record;
      }), next_cursor: null,
    };
    const project = projects.find(project => path.includes(`/projects/${project.id}/tasks`));
    if (path.endsWith("/cross-project-dependencies")) return {
      contract: "human-cross-project-dependencies-1", project_id: path.split("/")[4], items: [], next_cursor: null,
    };
    if (!project) throw new Error(`Unexpected read: ${path}`);
    if (hold === project.id) await new Promise<void>((resolve, reject) => {
      release = resolve;
      signal?.addEventListener("abort", () => { aborted = true; reject(signal.reason); }, { once: true });
    });
    const node = { ...graphNode("task", 50), title: `${project.label} task`, state: "ready", story_points: 2 };
    const envelope = graphEnvelope(path.includes("/graph")
      ? { root_id: node.id, nodes: [node], edges: [], truncated: false }
      : { items: [node], next_cursor: null, executions: [] });
    return { ...envelope, project: { ...envelope.project, id: project.id, name: project.label } };
  });
});
afterEach(() => { client?.clear(); vi.useRealTimers(); localStorage.clear(); });

test("running projects expand; stopped, disabled and absent supervisors keep one summary and send no task reads", async () => {
  show();
  await screen.findByRole("link", { name: /Running task/ });
  expect(toggle("Running", true)).toHaveAttribute("aria-expanded", "true");
  for (const project of projects.slice(1)) {
    expect(toggle(project.label, false)).toHaveAttribute("aria-expanded", "false");
    expect(task(project.label)).not.toBeInTheDocument();
    expect(taskReads(project.id)).toHaveLength(0);
    expect(within(toggle(project.label, false).parentElement!).queryByRole("note")).not.toBeInTheDocument();
  }
  expect(document.querySelectorAll("[data-gantt-project]")).toHaveLength(4);
});

test("keyboard toggles lazy loading and persists both overrides across a reload", async () => {
  const user = userEvent.setup();
  const view = show();
  await screen.findByRole("link", { name: /Running task/ });
  hold = projects[1]!.id;
  toggle("Stopped", false).focus();
  await user.keyboard("{Enter}");
  expect(toggle("Stopped", true)).toHaveAttribute("aria-expanded", "true");
  await screen.findByText("Loading tasks…");
  await waitFor(() => expect(release).toBeDefined());
  hold = undefined;
  await act(async () => release!());
  await screen.findByRole("link", { name: /Stopped task/ });
  toggle("Running", true).focus();
  await user.keyboard(" ");
  expect(task("Running")).not.toBeInTheDocument();
  view.unmount(); client.clear();
  vi.mocked(apiGet).mockClear();
  show();
  await screen.findByRole("link", { name: /Stopped task/ });
  expect(toggle("Running", false)).toHaveAttribute("aria-expanded", "false");
  expect(taskReads(projects[0]!.id)).toHaveLength(0);
});

test("collapsing all projects stops task polling and expanding resumes it", async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
  show();
  await screen.findByRole("link", { name: /Running task/ });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await user.click(toggle("Running", true));
  expect(screen.queryAllByRole("link", { name: / task/ })).toHaveLength(0);
  vi.mocked(apiGet).mockClear();
  await act(async () => { await vi.advanceTimersByTimeAsync(40_001); });
  for (const project of projects) expect(taskReads(project.id)).toHaveLength(0);
  await user.click(toggle("Stopped", false));
  await screen.findByRole("link", { name: /Stopped task/ });
  vi.mocked(apiGet).mockClear();
  await act(async () => { await vi.advanceTimersByTimeAsync(20_001); });
  expect(taskReads(projects[1]!.id).length).toBeGreaterThan(0);
  expect(taskReads(projects[0]!.id)).toHaveLength(0);
});

test("collapsing during a load aborts the request and does not start graph reads", async () => {
  const user = userEvent.setup();
  show();
  await screen.findByRole("link", { name: /Running task/ });
  hold = projects[1]!.id;
  await user.click(toggle("Stopped", false));
  await waitFor(() => expect(release).toBeDefined());
  await user.click(toggle("Stopped", true));
  await waitFor(() => expect(aborted).toBe(true));
  expect(taskReads(projects[1]!.id).filter(([path]) => path.includes("/tasks"))).toHaveLength(1);
  expect(task("Stopped")).not.toBeInTheDocument();
});

test("reopening a recently loaded project refreshes its cached tracks", async () => {
  const user = userEvent.setup();
  show();
  await screen.findByRole("link", { name: /Running task/ });
  await user.click(toggle("Running", true));
  vi.mocked(apiGet).mockClear();
  await user.click(toggle("Running", false));
  await waitFor(() => expect(taskReads(projects[0]!.id).filter(([path]) => path.endsWith("/graph"))).toHaveLength(1));
  expect(task("Running")).toBeInTheDocument();
});

test("skips project binding reads when no project supervisor is running", async () => {
  vi.mocked(readSupervisors).mockResolvedValue({ ...fleet, supervisors: [{
    ...fleet.supervisors[0]!, project_id: projects[0]!.id, enabled: false, phase: "stopped" as const,
  }] } as Awaited<ReturnType<typeof readSupervisors>>);
  show();
  await waitFor(() => expect(readSupervisors).toHaveBeenCalled());
  expect(document.querySelectorAll("[data-gantt-project]")).toHaveLength(4);
  for (const project of projects) {
    expect(toggle(project.label, false)).toHaveAttribute("aria-expanded", "false");
    expect(taskReads(project.id)).toHaveLength(0);
  }
  expect(vi.mocked(apiGet).mock.calls.filter(([path]) => path.startsWith("/api/projects"))).toHaveLength(0);
});

test("focusRunning keeps collapsed summaries name-only and leaves unrelated work behind the toggle", async () => {
  const user = userEvent.setup();
  show(true);
  await screen.findByRole("button", { name: "Show other work (1)" });
  expect(within(toggle("Running", true).parentElement!).getByRole("note")).toHaveTextContent("No running tasks");
  expect(task("Running")).not.toBeInTheDocument();
  expect(within(toggle("Stopped", false).parentElement!).queryByRole("note")).not.toBeInTheDocument();
  expect(taskReads(projects[1]!.id)).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "Show other work (1)" }));
  await screen.findByRole("link", { name: /Running task/ });
});
