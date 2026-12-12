import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet } from "../../api/client";
import { scopedKey } from "../../api/queryKeys";
import { useScope } from "../../app/scope";
import { useSession } from "../../app/session";
import { scopedPlaybooksBase as base } from "./scopedContracts";

export function useScopedRead<T>(resource: string, path: string, id?: string) {
  const [scope] = useScope();
  const { queryContext } = useSession();
  return useQuery({ queryKey: scopedKey(queryContext, scope, resource, { id, path }),
    queryFn: ({ signal }) => apiGet<T>(`${base}${path}`, signal), retry: false });
}
export function useRefreshPlaybooks() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ predicate: query => query.queryKey.some(part => typeof part === "string" && part.startsWith("scoped-playbook")) });
}
