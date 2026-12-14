import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError, isHttpClientError } from "../../../api/client";
import { CROSS_DEPENDENCIES, readTaskEdges, writeDependency, type Change, type Operation } from "../../../api/crossProjectDependencies";
import { queryKey } from "../../../api/queryKeys";
import { PANEL_READ, useSession } from "../../../app/session";

export function useDependencies(project: string, task: string) {
  const { queryContext } = useSession();
  return useInfiniteQuery({
    queryKey: queryKey(queryContext, CROSS_DEPENDENCIES, { project, task }),
    queryFn: ({ signal, pageParam }) => readTaskEdges(project, task, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page, _all, _cursor, seen) => seen.includes(page.next_cursor) ? null : page.next_cursor,
    meta: PANEL_READ,
    refetchInterval: 20_000,
    retry: false,
  });
}

function failure(error: ApiError) {
  if (error.status === 403) return "You no longer have access to edit these dependencies.";
  if (error.status === 404) return "This task or project is unavailable.";
  if (error.status === 409) return error.serverMessage ?? "AQ refused this change. Check for a cycle, duplicate or changed task, then review the refreshed dependencies.";
  return error.serverMessage ?? "AQ refused this dependency change.";
}

const updates = [
  CROSS_DEPENDENCIES, "human-graph-gantt", "human-graph-task-work", "human-graph-task-summary",
  "human-graph-detail", "all-project-work", "overview", "overview-task-contributions",
];

export function useDependencyChange(project: string, task: string) {
  const { queryContext, reportAccessDenied } = useSession();
  const cache = useQueryClient();
  const mutation = useMutation({
    mutationFn: (body: Operation) => writeDependency(project, task, body),
    retry: false,
    onError: error => {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) reportAccessDenied(error);
    },
    onSettled: () => cache.invalidateQueries({
      predicate: q => q.queryKey[0] === "aq" && q.queryKey[1] === queryContext.principalId && updates.includes(String(q.queryKey[4])),
    }),
  });
  const { error, variables } = mutation;
  const retry = error && !isHttpClientError(error) && variables ? () => mutation.mutate(variables) : undefined;
  function change(edit: Change, expected_version: string) {
    if (mutation.isPending || retry) return;
    mutation.mutate({ ...edit, operation_id: crypto.randomUUID(), expected_version });
  }
  return {
    change, retry, reset: mutation.reset, pending: mutation.isPending, confirmed: mutation.isSuccess ? variables?.action : undefined,
    problem: error && (isHttpClientError(error) ? failure(error) : "AQ did not confirm this change. Retry the same request to check its outcome."),
  };
}
