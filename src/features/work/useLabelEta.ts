import { useQuery } from "@tanstack/react-query";
import { adaptWorkDurations } from "../../api/adapters/workDurations";
import { apiGet } from "../../api/client";
import { queryKey } from "../../api/queryKeys";
import { PANEL_READ, useSession } from "../../app/session";
import { estimateLabelEta } from "./labelEta";

export function useLabelEta(project: string | undefined, label: string | null) {
  const { queryContext } = useSession();
  return useQuery({
    queryKey: queryKey(queryContext, "work-label-eta", { project, label }),
    enabled: !!project && !!label,
    meta: PANEL_READ,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const request = { project_id: project!, label: label! };
      const history = adaptWorkDurations(await apiGet<unknown>(
        `/api/human/work/label-durations?${new URLSearchParams(request)}`, signal), request);
      const local = estimateLabelEta(history);
      if (local.kind !== "insufficient") return local;
      const projectRequest = { project_id: project! };
      const projectHistory = adaptWorkDurations(await apiGet<unknown>(
        `/api/human/work/project-durations?${new URLSearchParams(projectRequest)}`, signal), projectRequest);
      return estimateLabelEta(history, projectHistory);
    },
  });
}
