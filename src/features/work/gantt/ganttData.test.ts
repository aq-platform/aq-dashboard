import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiError } from "../../../api/client";
import { GANTT_GRAPH_CONCURRENCY, readGantt, readLimiter, type GanttSnapshot } from "./ganttData";

vi.mock("../../../api/client", async importOriginal => ({
  ...await importOriginal<typeof import("../../../api/client")>(),
  apiGet: vi.fn((path: string, signal?: AbortSignal) => server.get(path, signal)),
}));

/**
 * A simulated AQ human listener for the Gantt scan: every request takes `latency` virtual
 * milliseconds (fake timers), so elapsed time counts sequential round trips, not CPU time.
 */
class FakeAq {
  requests: string[] = [];
  inFlight = 0;
  peak = 0;
  latency: (path: string) => number = () => ROUND_TRIP;
  failures = new Map<string, () => unknown>();
  private projects = new Map<string, { tasks: ReturnType<typeof node>[]; edges: ReturnType<typeof edge>[] }>();

  addProject(project: string, tasks: number, chain: number) {
    const nodes = Array.from({ length: tasks }, (_, index) => node(project, index));
    // Chains of `chain` tasks: each task blocks the next one in its chain.
    const edges = nodes.slice(1).flatMap((target, index) => (index + 1) % chain ? [edge(project, nodes[index]!.id, target.id)] : []);
    this.projects.set(project, { tasks: nodes, edges });
  }

  async get(path: string, signal?: AbortSignal): Promise<unknown> {
    this.requests.push(path);
    this.inFlight++;
    this.peak = Math.max(this.peak, this.inFlight);
    try {
      await new Promise(resolve => setTimeout(resolve, this.latency(path)));
      signal?.throwIfAborted();
      const failure = this.failures.get(path.split("?")[0]!);
      return failure ? failure() : this.respond(path);
    } finally {
      this.inFlight--;
    }
  }

  private respond(path: string) {
    const url = new URL(path, "http://aq.test");
    const [, , , , project, collection, task, graph] = url.pathname.split("/");
    const data = this.projects.get(project!)!;
    if (collection === "cross-project-dependencies") return { project_id: project, items: [], next_cursor: null };
    if (graph === "graph") {
      const touching = data.edges.filter(e => e.source === task || e.target === task);
      const near = new Set([task, ...touching.flatMap(e => [e.source, e.target])]);
      return envelope(project!, {
        root_id: task, parent: null, expansion: null, truncated: false,
        nodes: data.tasks.filter(n => near.has(n.id)), edges: data.edges.filter(e => near.has(e.source) && near.has(e.target)),
      });
    }
    const offset = Number(url.searchParams.get("cursor")?.slice(2) ?? 0);
    const limit = Number(url.searchParams.get("limit"));
    const next = offset + limit;
    return envelope(project!, {
      items: data.tasks.slice(offset, next), executions: [], next_cursor: next < data.tasks.length ? `o:${next}` : null,
    });
  }
}

const ROUND_TRIP = 50;
const NO_FILTER = { q: "", label: null };
let server: FakeAq;

const uuid = (prefix: number, index: number) => `00000000-0000-4000-8${prefix.toString(16).padStart(3, "0")}-${index.toString(16).padStart(12, "0")}`;
const PROJECT_A = uuid(1, 0), PROJECT_B = uuid(2, 0);

function node(project: string, index: number) {
  return {
    id: `${project.slice(0, 23)}-${(index + 1).toString(16).padStart(12, "0")}`, kind: "task", title: `Task ${index + 1}`,
    body: "Fixture task.", acceptance_criteria: "", labels: [], task_state: "active", state: "ready", verification: "unverified", content_type: "note",
    retired: false, deleted: false, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", version: "1",
    content_revision: "1", created_by: "fixture", provenance: [], last_verified_by: null, last_verified_at: null,
    retirement_reason: null, valid_from: null, valid_until: null, review_at: null, successor_id: null, summary: null, summary_of_revision: null,
  };
}

function edge(project: string, source: string, target: string) {
  return {
    id: `${project.slice(0, 18)}-e000-${target.slice(-12)}`, source, target, edge_type: "blocks",
    description: null, version: "1", source_revision: null, target_revision: null,
  };
}

function envelope(project: string, data: unknown) {
  return {
    contract: "human-graph-1", observed_at: "2026-12-16T00:00:00Z", data,
    project: { id: project, name: `Project ${project.slice(-4)}`, revision: "1", workspace_id: uuid(9, Number.parseInt(project.slice(19, 23), 16)) },
  };
}

/** Runs a read to completion on the virtual clock; returns its snapshot, elapsed time and requests. */
async function measured(read: () => Promise<GanttSnapshot>) {
  const before = server.requests.length, start = Date.now();
  const pending = read();
  pending.catch(() => undefined);
  await vi.runAllTimersAsync();
  const snapshot = await pending;
  const requests = server.requests.slice(before);
  const count = (kind: RegExp) => requests.filter(path => kind.test(path)).length;
  return {
    snapshot, elapsed: Date.now() - start,
    list: count(/\/tasks\?/), graph: count(/\/graph$/), cross: count(/cross-project-dependencies/),
  };
}

const read = (project: string, batches = 1, from?: GanttSnapshot) =>
  readGantt(project, batches, new AbortController().signal, true, NO_FILTER, from?.continuation ?? undefined);

beforeEach(() => {
  vi.useFakeTimers();
  server = new FakeAq();
  server.addProject(PROJECT_A, 250, 5);
  server.addProject(PROJECT_B, 250, 5);
});

afterEach(() => {
  vi.useRealTimers();
});

test("a project's first batch reads its neighborhoods concurrently within the shared bound", async () => {
  const first = await measured(() => read(PROJECT_A));
  expect(first.snapshot.tasks).toHaveLength(100);
  expect(first.snapshot.dependencies).toHaveLength(80);
  expect(first.snapshot.partial).toBe(true);
  expect([first.list, first.cross, first.graph]).toEqual([4, 1, 100]);
  expect(server.peak).toBeLessThanOrEqual(GANTT_GRAPH_CONCURRENCY);
  // One serial scan takes 4 list pages + 100 neighborhoods = 104 round trips (the cross read overlaps the list).
  // Four concurrent reads need 4 + 25; a regression to serial reads fails this bound.
  expect(first.elapsed).toBeLessThanOrEqual(30 * ROUND_TRIP);
});

test("loading more tasks reads only the tasks the larger batch adds", async () => {
  const first = await measured(() => read(PROJECT_A));
  const more = await measured(() => read(PROJECT_A, 2, first.snapshot));
  expect([more.list, more.cross, more.graph]).toEqual([4, 1, 100]);
  expect(more.elapsed).toBeLessThanOrEqual(30 * ROUND_TRIP);
  expect(more.snapshot.tasks).toHaveLength(200);
  expect(more.snapshot.read).toBe(200);

  // The continued batch shows exactly what a fresh read of both batches shows.
  const fresh = await measured(() => read(PROJECT_A, 2));
  expect(fresh.graph).toBe(200);
  expect(more.snapshot.tasks).toEqual(fresh.snapshot.tasks);
  expect(more.snapshot.dependencies).toEqual(fresh.snapshot.dependencies);
  expect(more.snapshot.partial).toBe(fresh.snapshot.partial);
});

test("the scan's outcome does not depend on which response arrives first", async () => {
  const uniform = await measured(() => read(PROJECT_A, 2));
  let turn = 0;
  server.latency = () => [90, 10, 50, 30, 70][turn++ % 5]!;
  const shuffled = await measured(() => read(PROJECT_A, 2));
  expect(shuffled.snapshot.tasks).toEqual(uniform.snapshot.tasks);
  expect(shuffled.snapshot.dependencies).toEqual(uniform.snapshot.dependencies);
});

test("all loaded projects share one bound on concurrent Graph reads", async () => {
  const start = Date.now();
  const both = Promise.all([read(PROJECT_A), read(PROJECT_B)]);
  await vi.runAllTimersAsync();
  const [a, b] = await both;
  expect(a.tasks).toHaveLength(100);
  expect(b.tasks).toHaveLength(100);
  expect(server.peak).toBeLessThanOrEqual(GANTT_GRAPH_CONCURRENCY);
  // Both projects' 208 Graph reads run four at a time (plus the overlapping cross reads).
  expect(Date.now() - start).toBeLessThanOrEqual(56 * ROUND_TRIP);
});

test("an unavailable neighborhood marks the tracks partial; a refused one fails the read and cancels the rest", async () => {
  const seed = node(PROJECT_A, 10).id;
  const path = `/api/human/projects/${PROJECT_A}/tasks/${seed}/graph`;
  server.failures.set(path, () => { throw new ApiError("http", "Graph read unavailable", { status: 503 }); });
  const unavailable = await measured(() => readGantt(PROJECT_A, 1, new AbortController().signal, false, NO_FILTER));
  expect(unavailable.snapshot.tasks).toHaveLength(100);
  expect(unavailable.snapshot.partial).toBe(true);

  server.failures.set(path, () => { throw new ApiError("http", "Forbidden", { status: 403 }); });
  const pending = readGantt(PROJECT_A, 1, new AbortController().signal, false, NO_FILTER);
  const refused = expect(pending).rejects.toMatchObject({ status: 403 });
  await vi.runAllTimersAsync();
  await refused;
  expect(server.inFlight).toBe(0);
});

test("the read limiter passes a released slot to the next waiting read in order", async () => {
  const limit = readLimiter(2);
  const order: number[] = [];
  let running = 0, peak = 0;
  const job = (id: number, ms: number) => limit(async () => {
    running++;
    peak = Math.max(peak, running);
    await new Promise(resolve => setTimeout(resolve, ms));
    order.push(id);
    running--;
  });
  const all = Promise.all([job(1, 30), job(2, 10), job(3, 10), job(4, 10)]);
  await vi.runAllTimersAsync();
  await all;
  expect(peak).toBe(2);
  expect(order).toEqual([2, 3, 1, 4]);
});
