import { isRecord, timestampMs } from "../../api/adapters/contract";
import { validGraphId } from "../../api/adapters/humanGraph";
import { openEnumValue, text } from "./taskWorkFields";

/** Optional readiness extension; this remains separate from pinned #546 hold observations. */
export type TaskRecovery = {
  owner?: string;
  action?: string;
  blocked_since_ms?: number;
  last_progress_at_ms?: number;
  last_checked_at_ms?: number;
  next_check_at_ms?: number | null;
  open_decision?: { id: string; kind: "review" | "playbook" };
};

function recoveryTime(raw: unknown): number | undefined {
  const ms = typeof raw === "string" ? Date.parse(raw) : raw;
  return timestampMs(ms) ? ms : undefined;
}

export function adaptTaskRecovery(raw: unknown): TaskRecovery | undefined {
  if (!isRecord(raw)) return undefined;
  const decision = raw.open_decision;
  return {
    owner: openEnumValue(raw.owner) ? raw.owner : undefined,
    action: text(raw.action, 512) ? raw.action : undefined,
    blocked_since_ms: recoveryTime(raw.blocked_since),
    last_progress_at_ms: recoveryTime(raw.last_progress_at),
    last_checked_at_ms: recoveryTime(raw.last_checked_at),
    next_check_at_ms: raw.next_check_at === null ? null : recoveryTime(raw.next_check_at),
    open_decision: isRecord(decision) && validGraphId(decision.id) && (decision.kind === "review" || decision.kind === "playbook")
      ? { id: decision.id, kind: decision.kind } : undefined,
  };
}
