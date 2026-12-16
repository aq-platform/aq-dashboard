import { useLatestSearchParams } from "../../app/useLatestSearchParams";
import type { ReactNode } from "react";
import { GRAPH_MAX_PAGES, GRAPH_PAGE_SIZE, mergeGraphPages, validGraphId, type GraphNode } from "../../api/adapters/humanGraph";
import { useGraphList } from "../../api/humanGraphReads";
import { workStateFilter } from "./labels";
import { useEscapeFocus } from "./useSelectionFocus";
import { workViewOf } from "./workView";
import { taskSearch, updateWorkFilter } from "./taskSearch";

export type WorkSpaceProps = { project?: string; detailProject?: string; id?: string; action?: ReactNode };

function mergedRows(query: ReturnType<typeof useGraphList>) {
  try { return { rows: mergeGraphPages(query.data?.pages ?? [], true) }; }
  catch (mergeError) { return { rows: [] as GraphNode[], mergeError }; }
}

export function filteredRows(rows: GraphNode[], state: ReturnType<typeof workStateFilter>, openOnly: boolean, _held?: ReadonlyMap<string, string>) {
  if (openOnly) return rows.slice(0, GRAPH_MAX_PAGES * GRAPH_PAGE_SIZE);
  if (state === "all" || state === "open") return rows;
  return rows.filter(row => row.state === state || row.task_state === state);
}

function viewFilters(params: URLSearchParams) {
  const { q, label } = taskSearch(params);
  const state = workStateFilter(params.get("state"));
  const view = workViewOf(params);
  const graph = view === "graph", gantt = view === "gantt";
  const list = !graph && !gantt;
  // Open list pages already use AQ's readiness sort and contain only open tasks.
  return { q, state, label, graph, gantt, openOnly: state === "open" && list, openRead: (state === "open" || state === "running") && list };
}

function taskRoot(root: string | null, selected: string | undefined, visible: GraphNode[]) {
  if (validGraphId(root)) return root;
  return selected ?? visible[0]?.id;
}

export function useTaskWorkspaceModel({ project, detailProject = project, id }: WorkSpaceProps) {
  const [params, setParams] = useLatestSearchParams();
  const { q, state, label, graph, gantt, openOnly, openRead } = viewFilters(params);
  const query = useGraphList(gantt ? "" : project ?? "", "task", q, openRead, label, state);
  const { rows, mergeError } = mergedRows(query);
  // Expand (spec 0004 §3): the inspector takes the full width; `?focus=1` keeps it linkable across reloads.
  const focused = !!id && params.get("focus") === "1";
  const filtered = filteredRows(rows, state, openOnly);
  const search = params.toString() ? `?${params}` : "";
  const root = params.get("root");
  // With no selection the graph roots on the first loaded task, never a "pick one first" placeholder.
  const graphRoot = taskRoot(root, id, filtered);
  const unavailable = query.isError || !!mergeError;
  const update = (key: string, value: string) => setParams(p => updateWorkFilter(p, key, value));
  useEscapeFocus(focused, update);
  return { q, state, label, graph, gantt, openOnly, query, rows, mergeError, focused, filtered, search, graphRoot, unavailable, update, project, id, detailProject };
}
export type Model = ReturnType<typeof useTaskWorkspaceModel>;
