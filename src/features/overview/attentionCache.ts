import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { OverviewView } from "../../api/adapters/inspection";
import type { Read } from "../../app/useRead";
import { refreshOverview } from "../decisions/decisionHooks";

type Cached = Read<OverviewView>;

function withoutItem(cached: Cached, id: string): Cached {
  const attention = cached.view.attention.filter(item => item.id !== id);
  if (attention.length === cached.view.attention.length) return cached;
  const { needs_you } = cached.view.counts;
  const counts = { ...cached.view.counts, needs_you: needs_you.value === null ? needs_you : { ...needs_you, value: Math.max(0, needs_you.value - 1) } };
  return { ...cached, view: { ...cached.view, attention, counts } };
}

const isOverview = (principalId: string) => ({ queryKey }: { queryKey: QueryKey }) =>
  queryKey[0] === "aq" && queryKey[1] === principalId && queryKey[4] === "overview";

/**
 * The server confirmed the item is settled (for example its question was answered): it leaves
 * every cached overview (the list and the needs-you count) at once, then the overview is re-read
 * so the server's view, not the guess, is what stays.
 */
export async function removeAttentionItem(client: QueryClient, principalId: string, id: string) {
  const filters = { predicate: isOverview(principalId) };
  await client.cancelQueries(filters);
  client.setQueriesData<Cached>(filters, cached => cached && withoutItem(cached, id));
  await refreshOverview(client, principalId);
}
