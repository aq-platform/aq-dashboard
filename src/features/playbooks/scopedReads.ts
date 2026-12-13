import { useQueryClient } from "@tanstack/react-query";

export function useRefreshPlaybooks() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ predicate: query => query.queryKey.some(part => typeof part === "string" && part.startsWith("scoped-playbook")) });
}
