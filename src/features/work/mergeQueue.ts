import { useEffect, useReducer } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ListReason } from "../../api/adapters/taskListReadiness";
import { useOnline } from "../../components/useOnline";
import type { TaskStatus } from "./labels";

export function queueDeadline(reason?: ListReason) {
  if ((reason?.code === "merge_queued" || reason?.code === "awaiting_checks") && Number.isSafeInteger(reason.valid_until_ms)) return reason.valid_until_ms;
}

/** One expiry timer for the visible list, including when polling stops. */
export function useQueueClock(deadlines: (number | undefined)[], retained = false) {
  const online = useOnline();
  const client = useQueryClient();
  const [, refresh] = useReducer(n => n + 1, 0);
  const now = online && !retained ? Date.now() : Infinity;
  const next = deadlines.reduce<number>((earliest, end) => end && end > now ? Math.min(earliest, end) : earliest, Infinity);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => {
      refresh();
      void client.invalidateQueries({ predicate: query =>
        ["human-graph-list", "all-project-work", "human-graph-gantt"].includes(String(query.queryKey[4])) });
    }, Math.max(0, next - Date.now()));
    return () => clearTimeout(timer);
  }, [client, next]);
  return Number.isFinite(next) ? now : Infinity;
}

/** Display only. AQ still counts and filters these tasks as held. Expiry is exclusive. */
export function queueStatus(status: TaskStatus, reason: ListReason | undefined, now: number): TaskStatus {
  const deadline = queueDeadline(reason);
  return status === "held" && deadline !== undefined && deadline > now
    ? reason!.code as "awaiting_checks" | "merge_queued" : status;
}
