import type { WorkStateFilter } from "./labels";

/** Project reads reject state=open. sort=readiness selects and orders the five open states. */
export function workListParams(state: WorkStateFilter, q: string, label: string | null, limit: number) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (q) params.set("q", q);
  if (label) params.set("label", label);
  if (!["all", "completed", "canceled"].includes(state)) params.set("sort", "readiness");
  if (!["open", "all", "completed", "canceled"].includes(state)) params.set("state", state);
  return params;
}
