import { isRecord, timestampMs } from "../../api/adapters/contract";
import { validGraphId } from "../../api/adapters/humanGraph";
import { openEnumValue, text } from "./taskWorkFields";

/** Optional readiness extension; this remains separate from pinned #546 hold observations. */
export type TaskRecovery = {
  owner?: string;
  action?: string;
  next_check_at_ms?: number | null;
  open_decision?: { id: string; kind: "review" | "playbook" };
};

export function adaptTaskRecovery(raw: unknown): TaskRecovery | undefined {
  if (!isRecord(raw)) return undefined;
  const next = typeof raw.next_check_at === "string" ? Date.parse(raw.next_check_at) : raw.next_check_at;
  const decision = raw.open_decision;
  return {
    owner: openEnumValue(raw.owner) ? raw.owner : undefined,
    action: text(raw.action, 512) ? raw.action : undefined,
    next_check_at_ms: next === null || timestampMs(next) ? next : undefined,
    open_decision: isRecord(decision) && validGraphId(decision.id) && (decision.kind === "review" || decision.kind === "playbook")
      ? { id: decision.id, kind: decision.kind } : undefined,
  };
}
