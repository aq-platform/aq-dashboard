/** The Work views. Gantt is the primary view: it is listed first and opens when the route names no view. */
export type WorkViewName = "gantt" | "list" | "graph";
export const DEFAULT_WORK_VIEW: WorkViewName = "gantt";
/** Navigation order of the Work view switch. The graph is reached from a task selection, not from the switch. */
export const WORK_VIEW_ORDER = ["gantt", "list"] as const;

export function workViewOf(params: URLSearchParams): WorkViewName {
  const view = params.get("view");
  return view === "list" || view === "graph" || view === "gantt" ? view : DEFAULT_WORK_VIEW;
}
