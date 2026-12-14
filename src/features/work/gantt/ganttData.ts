import { useQueries, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { adaptGraphNeighborhood, adaptGraphPage, GRAPH_MAX_PAGES, GRAPH_PAGE_SIZE, mergeGraphPages, type GraphEdge, type GraphNode, type GraphPage, type GraphEnvelope } from "../../../api/adapters/humanGraph";
import { apiGet, isProtectedReadFailure } from "../../../api/client";
import { CROSS_DEPENDENCIES, readProjectEdges, type ProjectDependency } from "../../../api/crossProjectDependencies";
import { graphPath } from "../../../api/humanGraphReads";
import { queryKey } from "../../../api/queryKeys";
import { PANEL_READ, useSession } from "../../../app/session";
import { points } from "../../../api/adapters/storyPoints";
import { listStatus, type TaskStatus } from "../labels";

export type GanttTask = { id: string; title: string; status: TaskStatus; storyPoints: number | null };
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

const inTrack = (node: GraphNode) => !node.deleted && !node.retired && node.task_state !== "completed";
const taskOrder: Partial<Record<TaskStatus, number>> = { running: 0, held: 1, active: 2, waiting: 3, draft: 4, canceled: 6 };
export const ganttTaskPriority = (status: TaskStatus) => taskOrder[status] ?? 5;

type ProjectRead = { project: string; path: string; signal: AbortSignal; taskLimit: number };

async function readTaskPages({ project, path, signal, taskLimit }: ProjectRead, from?: TaskContinuation) {
  const pages = [...from?.pages ?? []];
  let cursor: string | null = from?.cursor ?? null;
  const pageLimit = taskLimit / GRAPH_PAGE_SIZE;
  do {
    const params = new URLSearchParams({ limit: String(GRAPH_PAGE_SIZE) });
    if (cursor) params.set("cursor", cursor);
    const page = adaptGraphPage(await apiGet<unknown>(`${path}?${params}`, signal), project, "task");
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
  const attempts = new Map(pages.flatMap(page => page.data.executions.map(e => [e.task_id, e.status] as const)));
  const status = (node: GraphNode) => listStatus(node, attempts.get(node.id));
  const known = new Map(rows.map(node => [node.id, node]));
  const edges = new Map<string, GraphEdge>();
  // Visit running work first. Follow omitted list neighbors within the same bounded scan.
  const queue = rows.filter(inTrack).sort((a, b) => ganttTaskPriority(status(a)) - ganttTaskPriority(status(b)));
  const queued = new Set(queue.map(node => node.id));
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
  if (!previous || BigInt(node.version) > BigInt(previous.version)) state.known.set(node.id, node);
  if (state.queued.has(node.id) || !neighbors.has(node.id)) return;
  if (inTrack(state.known.get(node.id)!)) {
    state.queued.add(node.id);
    state.queue.push(node);
  }
}

function recordNeighborhood(snapshot: Neighborhood, state: ScanState) {
  const { binding } = state;
  if (snapshot.project.workspace_id !== binding.workspace_id || snapshot.project.revision !== binding.revision) return true;
  const neighbors = recordEdges(snapshot.data.edges, state);
  for (const node of snapshot.data.nodes) recordNode(node, neighbors, state);
  return snapshot.data.truncated;
}

async function visitNeighborhood(seed: GraphNode, read: ProjectRead, state: ScanState) {
  const { signal, path, project } = read;
  signal.throwIfAborted();
  try {
    const data = await apiGet<unknown>(`${path}/${seed.id}/graph`, signal);
    return recordNeighborhood(adaptGraphNeighborhood(data, project, seed.id), state);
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
    if (!inTrack(state.known.get(seed.id)!)) continue;
    const incomplete = await visitNeighborhood(seed, read, state);
    partial ||= incomplete;
  }
  return partial || state.queue.length > state.taskLimit;
}

function visibleTasks(state: ScanState, cross: ProjectDependency[]) {
  const { known, edges, status, queued } = state;
  const dependencies = [...edges.values()].filter(({ source, target }) => inTrack(known.get(source)!) && inTrack(known.get(target)!));
  const prerequisites = new Set(dependencies.map(edge => edge.target));
  const sources = new Set(dependencies.map(edge => edge.source));
  for (const edge of cross) {
    if (!edge.satisfied) (edge.direction === "incoming" ? prerequisites : sources).add(edge.task_id);
  }
  const tasks = [...queued].flatMap(id => {
    const node = known.get(id)!;
    if (!inTrack(node)) return [];
    const lifecycle = status(node);
    // A waiting label describes a recorded prerequisite. AQ's inspector owns scheduling readiness.
    const display = lifecycle === "active" && prerequisites.has(id) ? "waiting" : lifecycle;
    // A canceled prerequisite may still prevent progress. Keep it visible only while it has dependents.
    if (display === "canceled" && !sources.has(id)) return [];
    return [{ id, title: node.title, status: display, storyPoints: points(node) }];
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

async function readGantt(project: string, batches: number, signal: AbortSignal, crossEnabled: boolean, from?: TaskContinuation): Promise<GanttSnapshot> {
  const read = { project, signal, path: graphPath(project, "task"), taskLimit: batches * GANTT_TASK_BATCH };
  const list = await continueTaskPages(read, from);
  const state = scanState(list.pages, list.rows, read.taskLimit);
  const [incomplete, cross] = await Promise.all([
    readNeighborhoods(read, state),
    crossEnabled ? crossEdges(project, batches, signal) : { items: [], partial: false },
  ]);
  return {
    project: { id: project, label: state.binding.name },
    ...visibleTasks(state, cross.items),
    cross: cross.items,
    partial: Boolean(list.cursor) || incomplete || cross.partial,
    read: list.rows.length,
    continuation: list.cursor ? { pages: list.pages, cursor: list.cursor } : null,
  };
}

const ganttKey = (context: Parameters<typeof queryKey>[0], project: string, batches: number, crossEnabled: boolean) =>
  queryKey(context, "human-graph-gantt", { project, batches, crossEnabled });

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
export function useGanttProjects(projects: GanttProject[], taskBatches: Readonly<Record<string, number>> = {}) {
  const { queryContext, bootstrap } = useSession();
  const crossEnabled = bootstrap.capability(CROSS_DEPENDENCIES).enabled;
  const client = useQueryClient();
  return useQueries({
    queries: projects.map(({ id }) => {
      const batches = taskBatches[id] ?? 1;
      const key = (count: number) => ganttKey(queryContext, id, count, crossEnabled);
      return {
        queryKey: key(batches),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          readGantt(id, batches, signal, crossEnabled, previousBatch(client, key, batches)?.continuation ?? undefined),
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
