import { listReason, type ListReason } from "../../api/adapters/taskListReadiness";
import type { ReadinessView, TaskDetailView } from "../../api/adapters/inspection";

export const READINESS_LABEL: Record<ReadinessView["state"], string> = {
  draft: "Draft",
  ready: "Ready",
  running: "Running",
  waiting: "Waiting",
  blocked: "Blocked",
  needs_decision: "Needs decision",
  failed: "Failed",
  done: "Complete",
  canceled: "Canceled",
  unsupported: "Unsupported state",
};

/** Filter options, in workflow order. */
export const READINESS_FILTERS = [
  "needs_decision",
  "failed",
  "blocked",
  "waiting",
  "ready",
  "running",
  "done",
  "draft",
  "canceled",
] as const;

export const FACT_STATE_LABEL: Record<TaskDetailView["facts"][number]["state"], string> = {
  confirmed: "Confirmed",
  not_yet: "Not yet",
  unknown: "Unknown",
  unsupported: "Unsupported",
};

export const ATTEMPT_LABEL: Record<TaskDetailView["attempts"][number]["outcome"], string> = {
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
  canceled: "Canceled",
  unknown: "Outcome unknown",
  unsupported: "Unsupported outcome",
};

/** Shared readiness and history filters. Selection lives in `?state=`. */
export const WORK_STATE_FILTERS = ["open", "ready", "running", "waiting", "held", "draft", "completed", "canceled", "all"] as const;
export type WorkStateFilter = (typeof WORK_STATE_FILTERS)[number];
export const WORK_STATE_LABEL: Record<WorkStateFilter, string> = {
  open: "Open",
  all: "All history",
  draft: "Draft",
  ready: "Ready",
  waiting: "Waiting",
  held: "Held",
  running: "Running",
  completed: "Done",
  canceled: "Canceled",
};
/** Scope of the Open group. */
export const WORK_STATE_HINT: Partial<Record<WorkStateFilter, string>> = {
  open: "All ready, running, waiting, held and draft tasks",
  running: "Only tasks with an attempt executing on a worker now",
};
export const workStateFilter = (value: string | null): WorkStateFilter =>
  (WORK_STATE_FILTERS as readonly string[]).includes(value ?? "") ? (value as WorkStateFilter) : "open";

/** Shared status vocabulary for rows, bars and inspector badges. */
export type TaskStatus = "awaiting_checks" | "merge_queued" | "draft" | "active" | "ready" | "running" | "held" | "waiting" | "unknown" | "unrecognized" | "completed" | "canceled";
/** `unrecognized` is a readiness value from a newer server; the badge shows it as "Unknown (value)" (W77). */
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  draft: "Draft", active: "Active", ready: "Ready", running: "Running", merge_queued: "In merge queue", awaiting_checks: "Awaiting checks", held: "Held", waiting: "Waiting",
  unknown: "Readiness unknown", unrecognized: "Unknown state", completed: READINESS_LABEL.done, canceled: READINESS_LABEL.canceled,
};
/** "Unknown (value)": a neutral label for an open-enum value this bundle doesn't know (W77). */
export const unrecognizedLabel = (value: string) => `Unknown (${value})`;
/**
 * Attempt statuses after which no agent works on the task (aq-server execution authority: `finished`, `declined`,
 * `never_granted`; the fixture outcomes too). An attempt in one of them that still holds the task isn't "running"
 * (P1-01): the view says the task is held by an ended attempt instead.
 */
const ENDED_ATTEMPT = new Set(["finished", "declined", "never_granted", "failed", "succeeded", "canceled", "cancelled", "expired", "stopped"]);
export const attemptEnded = (status: string | null | undefined) => !!status && ENDED_ATTEMPT.has(status.toLowerCase());
function inactiveStatus(state: string | null): TaskStatus {
  switch (state) {
    case "draft": case "completed": case "canceled": return state;
    default: return "unknown";
  }
}

/** The list and Gantt use AQ's row readiness, never attempt or dependency guesses. */
export function rowStatus(status: TaskStatus, reason?: ListReason): string {
  const label = TASK_STATUS_LABEL[status];
  if (reason?.code === "merge_queued" || reason?.code === "awaiting_checks") return label;
  const detail = listReason(reason);
  if (!detail) return label;
  return detail.startsWith(`${label} `) ? detail : `${label} · ${detail}`;
}

export function listStatus(task: { task_state: string | null; state?: string }, _holding?: unknown, _readiness?: string): TaskStatus {
  if (task.task_state !== "active") return inactiveStatus(task.task_state);
  return ["ready", "running", "waiting", "held"].includes(task.state ?? "") ? task.state as TaskStatus : "unknown";
}
export function runningTask(task: { task_state: string | null; state?: string }, _holding?: unknown): boolean {
  return listStatus(task) === "running";
}
/** Rare record states keep a short inline marker on the one-line row. */
export function recordMarker(task: { retired?: boolean; deleted?: boolean }): string | null {
  return task.deleted ? "Deleted" : task.retired ? "Retired" : null;
}
