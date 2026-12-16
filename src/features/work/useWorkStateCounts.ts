import { useQuery } from "@tanstack/react-query";
import { PANEL_READ, useSession } from "../../app/session";
import { useScope } from "../../app/scope";
import { apiGet } from "../../api/client";
import { queryKey } from "../../api/queryKeys";
import { adaptGraphPage, GRAPH_PAGE_SIZE } from "../../api/adapters/humanGraph";
import { adaptWorkTaskList, WORK_PAGE_SIZE } from "../../api/adapters/workTaskList";
import { graphPath } from "../../api/humanGraphReads";
import { workListParams } from "./workListParams";

/** Counts omit the selected state, retaining the exact project, search and label scope. */
export function useWorkStateCounts(q: string, label: string | null) {
  const [scope] = useScope();
  const { queryContext, bootstrap } = useSession();
  const project = scope.kind === "project" ? scope.project_id : undefined;
  return useQuery({
    queryKey: queryKey(queryContext, "work-state-counts", { project, q, label }),
    enabled: !!project || bootstrap.capability("human.work.tasks.read").enabled,
    queryFn: async ({ signal }) => {
      const params = workListParams("open", q, label, project ? GRAPH_PAGE_SIZE : WORK_PAGE_SIZE);
      const raw = await apiGet<unknown>(`${project ? graphPath(project, "task") : "/api/human/work/tasks"}?${params}`, signal);
      return (project ? adaptGraphPage(raw, project, "task").data.state_counts : adaptWorkTaskList(raw).state_counts) ?? null;
    },
    refetchInterval: 20_000,
    meta: PANEL_READ,
  });
}
