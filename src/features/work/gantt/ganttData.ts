import { useQueries, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { adaptGraphNeighborhood, adaptGraphPage, GRAPH_MAX_PAGES, GRAPH_PAGE_SIZE, mergeGraphPages, type GraphEdge, type GraphNode, type GraphPage, type GraphEnvelope } from "../../../api/adapters/humanGraph";
import { ContractError } from "../../../api/adapters/contract";
import type { taskSearch } from "../taskSearch";
import { apiGet, isProtectedReadFailure } from "../../../api/client";
import { CROSS_DEPENDENCIES, readProjectEdges, type ProjectDependency } from "../../../api/crossProjectDependencies";
import { graphPath } from "../../../api/humanGraphReads";
import { queryKey } from "../../../api/queryKeys";
import { PANEL_READ, useSession } from "../../../app/session";
import { points } from "../../../api/adapters/storyPoints";
import { workListParams } from "../workListParams";
import { queueDeadline } from "../mergeQueue";
import { adaptTaskWork } from "../taskReadiness";
import { OPEN_STATES, type OpenState } from "../../../api/adapters/taskListReadiness";
import { listStatus, type TaskStatus, type WorkStateFilter } from "../labels";

export type GanttTask = { id: string; title: string; status: TaskStatus; queueUntil?: number; storyPoints: number | null; searchMatch?: boolean };
export type GanttDependency = { id: string; source: string; target: string };
export type GanttProject = { id: string; label: string };
/**
 * Where a partial task list continues: the pages read so far, the list cursor after them and the
 * task neighborhoods already read, so a larger batch reads only the tasks it adds.
 */
type TaskContinuation = { pages: GraphEnvelope<GraphPage>[]; cursor: string; neighborhoods?: ReadonlyMap<string, Neighborhood> };
export type GanttSnapshot = {
  project: GanttProject; tasks: GanttTask[]; dependencies: GanttDependency[]; partial: boolean;
  cross?: ProjectDependency[];
  /** Task list items read; `continuation` is set while the project's task list has more. */
  read: number; continuation: TaskContinuation | null;
};

export const GANTT_POLL_MS = 20_000;
/** Projects the All projects view loads at a time; scrolling to the end of the tracks loads the next batch. */
export const GANTT_PROJECT_BATCH = 4;
/** Tasks one batch of a project reads; a partial project loads another batch on request. */
export const GANTT_TASK_BATCH = GRAPH_PAGE_SIZE * GRAPH_MAX_PAGES;
/**
 * Human Graph reads the Gantt keeps in flight at once, across all loaded projects. AQ runs four
 * human Graph requests at a time and answers 503 to requests that queue too long, so more would
 * not finish sooner (contracts/live/human-graph).
 */
export const GANTT_GRAPH_CONCURRENCY = 4;

/** A first-in, first-out bound on concurrent reads; a released slot passes straight to the next waiter. */
export function readLimiter(limit: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  const acquire = () => {
    if (running < limit) {
      running++;
      return Promise.resolve();
    }
    return new Promise<void>(resolve => waiting.push(resolve));
  };
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else running--;
  };
  return async <T>(read: () => Promise<T>): Promise<T> => {
    await acquire();
    try {
      return await read();
    } finally {
      release();
    }
  };
}

const graphReads = readLimiter(GANTT_GRAPH_CONCURRENCY);

function limitedGet(path: string, signal: AbortSignal) {
  return graphReads(() => {
    signal.throwIfAborted();
    return apiGet<unknown>(path, signal);
  });
}

const inTrack = (node: GraphNode | undefined): node is GraphNode => !!node && !node.deleted && !node.retired;
const taskOrder: Partial<Record<TaskStatus, number>> = { ready: 0, running: 1, waiting: 2, held: 3, draft: 4, completed: 6, canceled: 7 };
export const ganttTaskPriority = (status: TaskStatus) => taskOrder[status] ?? 5;

type Search = ReturnType<typeof taskSearch> & { state?: WorkStateFilter };
type ProjectRead = { filter: Search; project: string; path: string; signal: AbortSignal; taskLimit: number };

async function readTaskPages({ project, path, signal, taskLimit, filter }: ProjectRead, from?: TaskContinuation) {
  const pages = [...from?.pages ?? []];
  let cursor: string | null = from?.cursor ?? null;
  const pageLimit = taskLimit / GRAPH_PAGE_SIZE;
  do {
    const params = workListParams(filter.state ?? "open", filter.q, filter.label, GRAPH_PAGE_SIZE);
    if (cursor) params.set("cursor", cursor);
    const page = adaptGraphPage(await limitedGet(`${path}?${params}`, signal), project, "task");
    const label = filter.label;
    if (label && page.data.items.some(node => !node.labels.includes(label))) {
      throw new ContractError("Gantt list ignored the label filter");
    }
    pages.push(page);
    cursor = page.data.next_cursor;
  } while (cursor && pages.length < pageLimit);
  // The Gantt bounds its own page count by task batch; still reject binding drift and repeated tasks.
  const rows = mergeGraphPages(pages, true);
  return { pages, rows, cursor };
}

/**
 * Continue a partial list from its cursor. Any failure (an expired cursor, binding drift)
 * restarts the read once from the first page; a lasting failure is thrown by that read.
 */
async function continueTaskPages(read: ProjectRead, from?: TaskContinuation) {
  if (from) {
    try {
      return { ...await readTaskPages(read, from), neighborhoods: from.neighborhoods };
    } catch {
      read.signal.throwIfAborted();
    }
  }
  // A restarted list may have a new binding, so it reuses no neighborhoods either.
  return { ...await readTaskPages(read), neighborhoods: undefined };
}

function scanState(pages: GraphEnvelope<GraphPage>[], rows: GraphNode[], taskLimit: number) {
  const binding = pages[0]!.project;
  const status = (node: GraphNode) => listStatus(node);
  const known = new Map(rows.map(node => [node.id, node]));
  const edges = new Map<string, GraphEdge>();
  // Visit ready work first. Follow omitted list neighbors within the same bounded scan.
  const queue = rows.filter(inTrack).sort((a, b) => ganttTaskPriority(status(a)) - ganttTaskPriority(status(b))).map(node => node.id);
  const queued = new Set(queue);
  return { binding, known, edges, queue, queued, status, taskLimit };
}

type ScanState = ReturnType<typeof scanState>;
type Neighborhood = ReturnType<typeof adaptGraphNeighborhood>;

function recordEdges(edges: GraphEdge[], state: ScanState) {
  const neighbors = new Set<string>();
  for (const edge of edges) {
    if (edge.edge_type !== "blocks") continue;
    state.edges.set(edge.id, edge);
    neighbors.add(edge.source);
    neighbors.add(edge.target);
  }
  return neighbors;
}

function recordNode(node: GraphNode, neighbors: Set<string>, state: ScanState) {
  const previous = state.known.get(node.id);
  if (!previous || BigInt(node.version) > BigInt(previous.version)) state.known.set(node.id, { ...node, state: previous?.state, reason: previous?.reason });
  if (state.queued.has(node.id) || !neighbors.has(node.id)) return;
  if (inTrack(state.known.get(node.id)!)) {
    state.queued.add(node.id);
    state.queue.push(node.id);
  }
}

function recordNeighborhood(snapshot: Neighborhood, state: ScanState) {
  const { binding } = state;
  if (snapshot.project.workspace_id !== binding.workspace_id || snapshot.project.revision !== binding.revision) return true;
  const neighbors = recordEdges(snapshot.data.edges, state);
  for (const node of snapshot.data.nodes) recordNode(node, neighbors, state);
  return snapshot.data.truncated;
}

/** One seed's neighborhood, or "incomplete" when it cannot be read now. Protected failures are thrown. */
async function fetchNeighborhood(seed: string, read: ProjectRead): Promise<Neighborhood | "incomplete"> {
  const { signal, path, project } = read;
  try {
    return adaptGraphNeighborhood(await limitedGet(`${path}/${seed}/graph`, signal), project, seed);
  } catch (error) {
    signal.throwIfAborted();
    if (isProtectedReadFailure(error)) throw error;
    return "incomplete";
  }
}

/**
 * Visits the queued seeds in queue order, as one serial scan would, while their reads run
 * concurrently: every seed known within the budget is requested at once (the shared limiter
 * bounds what runs), and results are applied in order, so the scan's outcome does not depend on
 * which response arrives first. Neighborhoods a smaller batch already read are reused.
 */
async function readNeighborhoods(read: ProjectRead, state: ScanState, reuse?: ReadonlyMap<string, Neighborhood>) {
  const visits = new Map<string, Promise<Neighborhood | "incomplete">>();
  const applied = new Map<string, Neighborhood>();
  let requested = 0;
  const budget = () => Math.min(state.queue.length, state.taskLimit);
  const visit = (seed: string) => {
    let pending = visits.get(seed);
    if (!pending) {
      const known = reuse?.get(seed);
      pending = known ? Promise.resolve(known) : fetchNeighborhood(seed, read);
      // Failures surface when the scan reaches the seed; an unreached one is never unhandled.
      pending.catch(() => undefined);
      visits.set(seed, pending);
    }
    return pending;
  };
  let partial = false;
  for (let index = 0; index < budget(); index++) {
    for (; requested < budget(); requested++) {
      const next = state.queue[requested]!, known = state.known.get(next);
      if (!known || inTrack(known)) void visit(next);
    }
    const seed = state.queue[index]!;
    const known = state.known.get(seed);
    if (known && !inTrack(known)) continue;
    const snapshot = await visit(seed);
    if (snapshot === "incomplete") {
      partial = true;
      continue;
    }
    applied.set(seed, snapshot);
    partial = recordNeighborhood(snapshot, state) || partial;
  }
  return { partial: partial || state.queue.length > state.taskLimit, neighborhoods: applied };
}

function visibleTasks(state: ScanState, matches?: Set<string>, filter: WorkStateFilter = "open") {
  const { known, edges, status, queued } = state;
  const dependencies = [...edges.values()].filter(({ source, target }) => inTrack(known.get(source)!) && inTrack(known.get(target)!));
  const tasks = [...queued].flatMap(id => {
    const node = known.get(id);
    if (!node || !inTrack(node)) return [];
    const lifecycle = status(node);
    if (filter === "open" ? !OPEN_STATES.includes(lifecycle as OpenState) : filter !== "all" && lifecycle !== filter) return [];
    return [{ id, title: node.title, status: lifecycle, queueUntil: queueDeadline(node.reason), storyPoints: points(node), searchMatch: matches?.has(id) }];
  });
  const visible = new Set(tasks.map(task => task.id));
  return { tasks, dependencies: dependencies.filter(({ source, target }) => visible.has(source) && visible.has(target)) };
}

async function crossEdges(project: string, batches: number, signal: AbortSignal) {
  try {
    return await readProjectEdges(project, batches * GRAPH_MAX_PAGES, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (isProtectedReadFailure(error)) throw error;
    return { items: [], partial: true };
  }
}

/** Reads one project's tracks; `from` continues a smaller batch of the same project. */
export async function readGantt(project: string, batches: number, outer: AbortSignal, crossEnabled: boolean, filter: Search, from?: TaskContinuation): Promise<GanttSnapshot> {
  // Reads still in flight when the scan ends early (a failure, a seed that left the tracks) are cancelled.
  const controller = new AbortController();
  const cancel = () => controller.abort(outer.reason);
  outer.addEventListener("abort", cancel);
  const signal = controller.signal;
  try {
    if (outer.aborted) cancel();
    const read = { project, signal, filter, path: graphPath(project, "task"), taskLimit: batches * GANTT_TASK_BATCH };
    // The project's cross-project edges do not depend on its task list: read both at once.
    const [list, cross] = await Promise.all([
      continueTaskPages(read, from),
      crossEnabled ? crossEdges(project, batches, signal) : { items: [], partial: false },
    ]);
    const state = scanState(list.pages, list.rows, read.taskLimit);
    const matches = filter.q || filter.label ? new Set(list.rows.map(row => row.id)) : undefined;
    // A filtered task list can omit every prerequisite in a neighboring project.
    // Seed those local endpoints within the existing scan budget. The shared
    // timeline includes only components connected to an actual search result.
    if (matches) {
      for (const edge of cross.items) {
        if (edge.satisfied || !edge.other?.enabled || state.queued.has(edge.task_id)) continue;
        state.queued.add(edge.task_id);
        state.queue.push(edge.task_id);
      }
    }
    const scan = await readNeighborhoods(read, state, list.neighborhoods);
    // Neighbors found only through graph edges lack list readiness. Fetch those
    // facts through the same shared limiter as the rest of the chart.
    await Promise.all(state.queue.slice(0, read.taskLimit).map(async id => {
      const node = state.known.get(id);
      if (!node || node.state || node.task_state !== "active") return;
      try {
        const work = adaptTaskWork(await limitedGet(`${read.path}/${id}/work`, signal), project, id).data;
        if (OPEN_STATES.includes(work.state as OpenState)) node.state = work.state as OpenState;
        else scan.partial = true;
        const obs = work.holdObservation;
        if (work.state === "held" && obs?.code === "merge_queued" && obs.freshness === "current" && !obs.inconsistent)
          node.reason = { code: obs.code, valid_until_ms: obs.valid_until_ms };
      } catch (error) {
        signal.throwIfAborted();
        if (isProtectedReadFailure(error)) throw error;
        scan.partial = true;
      }
    }));
    return {
      project: { id: project, label: state.binding.name },
      ...visibleTasks(state, matches, filter.state),
      cross: cross.items,
      partial: Boolean(list.cursor) || scan.partial || cross.partial,
      read: list.rows.length,
      continuation: list.cursor ? { pages: list.pages, cursor: list.cursor, neighborhoods: scan.neighborhoods } : null,
    };
  } finally {
    outer.removeEventListener("abort", cancel);
    controller.abort();
  }
}

const ganttKey = (context: Parameters<typeof queryKey>[0], project: string, batches: number, crossEnabled: boolean, filter: Search) =>
  queryKey(context, "human-graph-gantt", { project, batches, crossEnabled, ...filter });

/**
 * The first read of a larger task batch continues from the smaller batch's cursor. Later polls
 * re-read the project's loaded batches from the start, because list cursors expire.
 */
function previousBatch(client: QueryClient, key: (batches: number) => readonly unknown[], batches: number) {
  if (batches < 2 || client.getQueryData(key(batches))) return undefined;
  return client.getQueryData<GanttSnapshot>(key(batches - 1));
}

/**
 * Reads the given projects, each with its loaded task batches (default 1). Only these
 * observed queries poll: projects not yet loaded by scrolling, and superseded batches, send no requests.
 */
export function useGanttProjects(projects: GanttProject[], taskBatches: Readonly<Record<string, number>> = {}, filter: Search = { q: "", label: null }) {
  const { queryContext, bootstrap } = useSession();
  const crossEnabled = bootstrap.capability(CROSS_DEPENDENCIES).enabled;
  const client = useQueryClient();
  return useQueries({
    queries: projects.map(({ id }) => {
      const batches = taskBatches[id] ?? 1;
      const key = (count: number) => ganttKey(queryContext, id, count, crossEnabled, filter);
      return {
        queryKey: key(batches),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          readGantt(id, batches, signal, crossEnabled, filter, previousBatch(client, key, batches)?.continuation ?? undefined),
        // Keep the smaller batch on screen while the next one loads.
        placeholderData: () => batches > 1 ? client.getQueryData<GanttSnapshot>(key(batches - 1)) : undefined,
        staleTime: GANTT_POLL_MS,
        // Reopening a project refreshes even a recently cached snapshot.
        refetchOnMount: "always" as const,
        refetchInterval: GANTT_POLL_MS,
        meta: PANEL_READ,
        retry: false,
      };
    }),
  });
}
