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
import { adaptTaskWork } from "../taskReadiness";
import { OPEN_STATES, type OpenState } from "../../../api/adapters/taskListReadiness";
import { listStatus, type TaskStatus, type WorkStateFilter } from "../labels";

export type GanttTask = { id: string; title: string; status: TaskStatus; storyPoints: number | null; searchMatch?: boolean };
export type GanttDependency = { id: string; source: string; target: string };
export type GanttProject = { id: string; label: string };
/** Where a partial task list continues: the pages read so far and the list cursor after them. */
type TaskContinuation = { pages: GraphEnvelope<GraphPage>[]; cursor: string };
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
    const page = adaptGraphPage(await apiGet<unknown>(`${path}?${params}`, signal), project, "task");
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
      return await readTaskPages(read, from);
    } catch {
      read.signal.throwIfAborted();
    }
  }
  return readTaskPages(read);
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

async function visitNeighborhood(seed: string, read: ProjectRead, state: ScanState) {
  const { signal, path, project } = read;
  signal.throwIfAborted();
  try {
    const data = await apiGet<unknown>(`${path}/${seed}/graph`, signal);
    return recordNeighborhood(adaptGraphNeighborhood(data, project, seed), state);
  } catch (error) {
    signal.throwIfAborted();
    if (isProtectedReadFailure(error)) throw error;
    return true;
  }
}

async function readNeighborhoods(read: ProjectRead, state: ScanState) {
  let partial = false;
  for (let index = 0; index < Math.min(state.queue.length, state.taskLimit); index++) {
    const seed = state.queue[index]!;
    const known = state.known.get(seed);
    if (known && !inTrack(known)) continue;
    const incomplete = await visitNeighborhood(seed, read, state);
    partial ||= incomplete;
  }
  return partial || state.queue.length > state.taskLimit;
}

function visibleTasks(state: ScanState, matches?: Set<string>, filter: WorkStateFilter = "open") {
  const { known, edges, status, queued } = state;
  const dependencies = [...edges.values()].filter(({ source, target }) => inTrack(known.get(source)!) && inTrack(known.get(target)!));
  const tasks = [...queued].flatMap(id => {
    const node = known.get(id);
    if (!node || !inTrack(node)) return [];
    const lifecycle = status(node);
    if (filter === "open" ? !OPEN_STATES.includes(lifecycle as OpenState) : filter !== "all" && lifecycle !== filter) return [];
    return [{ id, title: node.title, status: lifecycle, storyPoints: points(node), searchMatch: matches?.has(id) }];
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

async function readGantt(project: string, batches: number, signal: AbortSignal, crossEnabled: boolean, filter: Search, from?: TaskContinuation): Promise<GanttSnapshot> {
  const read = { project, signal, filter, path: graphPath(project, "task"), taskLimit: batches * GANTT_TASK_BATCH };
  const list = await continueTaskPages(read, from);
  const state = scanState(list.pages, list.rows, read.taskLimit);
  const matches = filter.q || filter.label ? new Set(list.rows.map(row => row.id)) : undefined;
  const cross = crossEnabled ? await crossEdges(project, batches, signal) : { items: [], partial: false };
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
  let incomplete = await readNeighborhoods(read, state);
  // Neighborhood nodes carry lifecycle only. Obtain their status from the work read,
  // which is the same authority as list readiness, within the existing scan budget.
  for (const id of [...state.queued].slice(0, read.taskLimit)) {
    const node = state.known.get(id);
    if (!node || node.state || node.task_state !== "active") continue;
    try {
      const work = adaptTaskWork(await apiGet<unknown>(`${read.path}/${id}/work`, signal), project, id).data;
      if (OPEN_STATES.includes(work.state as OpenState)) node.state = work.state as OpenState;
      else incomplete = true;
    } catch (error) {
      signal.throwIfAborted();
      if (isProtectedReadFailure(error)) throw error;
      incomplete = true;
    }
  }
  return {
    project: { id: project, label: state.binding.name },
    ...visibleTasks(state, matches, filter.state),
    cross: cross.items,
    partial: Boolean(list.cursor) || incomplete || cross.partial,
    read: list.rows.length,
    continuation: list.cursor ? { pages: list.pages, cursor: list.cursor } : null,
  };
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
        refetchInterval: GANTT_POLL_MS,
        meta: PANEL_READ,
        retry: false,
      };
    }),
  });
}
