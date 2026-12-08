import { useQuery } from "@tanstack/react-query";
import { adaptLabelProgress, LABEL_PROGRESS_PATH, labelProgressSearch, type LabelProgressRequest } from "../../api/adapters/labelProgress";
import { apiGet } from "../../api/client";
import { queryKey } from "../../api/queryKeys";
import { PANEL_READ, useSession } from "../../app/session";

/** Owner label progress; the server supplies the authorized workspaces and every count and percentage. */
export function useLabelProgress(request: LabelProgressRequest | null) {
  const { queryContext } = useSession();
  return useQuery({
    queryKey: queryKey(queryContext, "work-label-progress", { ...request }),
    enabled: !!request,
    meta: PANEL_READ,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => adaptLabelProgress(
      await apiGet<unknown>(`${LABEL_PROGRESS_PATH}?${labelProgressSearch(request!)}`, signal), request!),
  });
}
