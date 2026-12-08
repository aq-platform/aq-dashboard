import { useLatestSearchParams } from "../../app/useLatestSearchParams";
import type { ReactNode } from "react";
import { GRAPH_MAX_PAGES, GRAPH_PAGE_SIZE, mergeGraphPages, validGraphId, type GraphNode } from "../../api/adapters/humanGraph";
import { useGraphList } from "../../api/humanGraphReads";
import { GANTT_POLL_MS } from "./gantt/ganttData";
import { runningTask, workStateFilter } from "./labels";
import { useTaskWork } from "./taskWork";
import { useEscapeFocus } from "./useSelectionFocus";
import { workViewOf } from "./workView";
import { LABEL_PARAM, labelParam } from "../../api/adapters/labelProgress";

export type WorkSpaceProps = { project?: string; detailProject?: string; id?: string; action?: ReactNode };

function mergedRows(query: ReturnType<typeof useGraphList>, openOnly: boolean) {
  try { return { rows: mergeGraphPages(query.data?.pages ?? [], openOnly) }; }
  catch (mergeError) { return { rows: [] as GraphNode[], mergeError }; }
}

export function filteredRows(rows: GraphNode[], state: ReturnType<typeof workStateFilter>, openOnly: boolean, held: ReadonlyMap<string, string>) {
  if (openOnly) return rows.slice(0, GRAPH_MAX_PAGES * GRAPH_PAGE_SIZE);
  if (state === "all" || state === "open") return rows;
  // Running: the page's `executions` name the attempt holding each task (X12); ended attempts don't count.
  if (state === "running") return rows.filter(row => runningTask(row, held.get(row.id)));
  return rows.filter(row => row.task_state === state);
}

function viewFilters(params: URLSearchParams) {
  const q = (params.get("q") ?? "").slice(0, 256);
  const state = workStateFilter(params.get("state"));
  const view = workViewOf(params);
  const graph = view === "graph", gantt = view === "gantt";
  const list = !graph && !gantt;
  // The exact label (`?label=`) is applied by the server to the list and graph-root reads; Gantt reads its own tracks.
  const label = gantt ? null : labelParam(params.get(LABEL_PARAM));
  // Running tasks are active, so the Running chip reads open tasks only, like Open, then keeps the executing ones.
  return { q, state, label, graph, gantt, openOnly: state === "open" && list, openRead: (state === "open" || state === "running") && list };
}

function taskRoot(root: string | null, selected: string | undefined, visible: GraphNode[]) {
  if (validGraphId(root)) return root;
  return selected ?? visible[0]?.id;
}

function useInspectedTask({ project = "", id = "", gantt }: { project?: string; id?: string; gantt: boolean }) {
  return useTaskWork(project, id, gantt ? GANTT_POLL_MS : undefined).data?.data;
}

export function useTaskWorkspaceModel({ project, detailProject = project, id }: WorkSpaceProps) {
  const [params, setParams] = useLatestSearchParams();
  const { q, state, label, graph, gantt, openOnly, openRead } = viewFilters(params);
  const query = useGraphList(gantt ? "" : project ?? "", "task", q, openRead, label);
  const { rows, mergeError } = mergedRows(query, openRead);
  // The attempt status per held task: an ended attempt that still holds the task reads as held, not running (P1-01).
  const held = new Map((query.data?.pages ?? []).flatMap(page => page.data.executions.map(e => [e.task_id, e.status] as const)));
  // The inspected task's work read (shared with the inspector, no extra request): its row follows AQ's `held`.
  const selectedWork = useInspectedTask({ project: detailProject, id, gantt });
  // Expand (spec 0004 §3): the inspector takes the full width; `?focus=1` keeps it linkable across reloads.
  const focused = !!id && params.get("focus") === "1";
  const filtered = filteredRows(rows, state, openOnly, held);
  const search = params.toString() ? `?${params}` : "";
  const root = params.get("root");
  // With no selection the graph roots on the first loaded task, never a "pick one first" placeholder.
  const graphRoot = taskRoot(root, id, filtered);
  const unavailable = query.isError || !!mergeError;
  const update = (key: string, value: string) => setParams(p => {
    const n = new URLSearchParams(p);
    if (value) n.set(key, value); else n.delete(key);
    return n;
  });
  useEscapeFocus(focused, update);
  return { q, state, label, graph, gantt, openOnly, query, rows, mergeError, held, selectedWork, focused, filtered, search, graphRoot, unavailable, update, project, id, detailProject };
}
export type Model = ReturnType<typeof useTaskWorkspaceModel>;
