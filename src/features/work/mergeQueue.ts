import { useEffect, useReducer } from "react";
import type { ListReason } from "../../api/adapters/taskListReadiness";
import { useOnline } from "../../components/useOnline";
import type { TaskStatus } from "./labels";

export function queueDeadline(reason?: ListReason) {
  if (reason?.code === "merge_queued" && Number.isSafeInteger(reason.valid_until_ms)) return reason.valid_until_ms;
}

/** One expiry timer for the visible list, including when polling stops. */
export function useQueueClock(deadlines: (number | undefined)[], retained = false) {
  const online = useOnline();
  const [, refresh] = useReducer(n => n + 1, 0);
  const now = online && !retained ? Date.now() : Infinity;
  const next = deadlines.reduce<number>((earliest, end) => end && end > now ? Math.min(earliest, end) : earliest, Infinity);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(refresh, Math.max(0, next - Date.now()));
    return () => clearTimeout(timer);
  }, [next]);
  return Number.isFinite(next) ? now : Infinity;
}

/** Display only. AQ still counts and filters this task as held. */
export function queueStatus(status: TaskStatus, deadline: number | undefined, now: number): TaskStatus {
  return status === "held" && deadline !== undefined && deadline > now ? "merge_queued" : status;
}
