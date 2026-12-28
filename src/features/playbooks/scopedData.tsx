import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiSendVoid } from "../../api/client";
import { queryKey, scopedKey } from "../../api/queryKeys";
import { useScope } from "../../app/scope";
import { useSession } from "../../app/session";
import { PlaybookReadStatus } from "./PlaybookReadStatus";
import { scopedPlaybooksBase as base, type CompileAnswer } from "./scopedContracts";
import { usePlaybookReadRetry } from "./playbookReads";

const resource = "scoped-playbooks";

export function useScopedRead<T>(path: string, enabled = true) {
  const [scope] = useScope();
  const retry = usePlaybookReadRetry();
  const { queryContext } = useSession();
  return useQuery({
    ...retry,
    queryKey: scopedKey(queryContext, scope, resource, { path }),
    queryFn: ({ signal }) => apiGet<T>(`${base}${path}`, signal),
    enabled,
  });
}

export function ScopedReadState({ query, label }: { query: { isError: boolean; failureReason?: Error | null; error: Error | null; refetch(): Promise<unknown> }; label: string }) {
  return <PlaybookReadStatus failureReason={query.failureReason} status={query.isError ? "error" : "pending"} error={query.error} label={label} onRetry={() => void query.refetch()} />;
}

type CompileAction = { kind: "compile"; revision: number }
  | { kind: "answer"; compileId: string; answer: CompileAnswer }
  | { kind: "restore"; compileId: string };

export function useScopedCompileAction(playbookPath: string) {
  const { queryContext } = useSession();
  const client = useQueryClient();
  const path = `${base}${playbookPath}/compiles`;
  return useMutation({
    mutationFn: (action: CompileAction) => {
      if (action.kind === "compile") return apiSendVoid("POST", path, { expected_revision: action.revision });
      return apiSendVoid("POST", `${path}/${encodeURIComponent(action.compileId)}/${action.kind}`,
        action.kind === "answer" ? { answer: action.answer } : undefined);
    },
    retry: false,
    onSettled: () => client.invalidateQueries({ queryKey: queryKey(queryContext, resource, {}).slice(0, -1) }),
  });
}
