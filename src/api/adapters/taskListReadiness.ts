import { ContractError, isRecord } from "./contract";

export const OPEN_STATES = ["ready", "running", "waiting", "held", "draft"] as const;
export type OpenState = typeof OPEN_STATES[number];
export type ListReason = { code: string; count?: number; hold_reason?: string; valid_until_ms?: number };
export type ListReadiness = { state?: OpenState; reason?: ListReason };
export type ReadinessCounts = Record<OpenState | "open", string> & { complete: boolean };
function check(ok: unknown): asserts ok {
  if (!ok) throw new ContractError("Invalid task list readiness");
}
export function adaptListReadiness(raw: Record<string, unknown>): ListReadiness {
  check(raw.state === undefined || OPEN_STATES.includes(raw.state as OpenState));
  const state = raw.state === undefined ? {} : { state: raw.state as OpenState };
  const r = raw.reason;
  // Older servers can omit the reason or its classification code.
  if (r == null || isRecord(r) && r.code == null) return state;
  check(isRecord(r) && typeof r.code === "string" && r.code.length > 0 && r.code.length <= 128);
  check(r.count === undefined || (Number.isSafeInteger(r.count) && Number(r.count) > 0));
  check(r.hold_reason === undefined || (typeof r.hold_reason === "string" && r.hold_reason.length <= 128));
  return { ...state, reason: r as ListReason };
}
export function adaptReadinessCounts(raw: unknown, scope: "project" | "all"): ReadinessCounts | undefined {
  if (raw === undefined) return undefined;
  check(isRecord(raw) && typeof raw.complete === "boolean");
  const result = { complete: raw.complete } as ReadinessCounts;
  for (const key of [...OPEN_STATES, "open"] as const) {
    const value = raw[key];
    check(scope === "project" ? typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value)
      : typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
    result[key] = String(value);
  }
  check(OPEN_STATES.reduce((sum, key) => sum + BigInt(result[key]), 0n) === BigInt(result.open));
  return result;
}

/** A compact explanation of the server's reason; never infer it from edges or attempts. */
export function listReason(reason?: ListReason): string | undefined {
  if (!reason) return undefined;
  if (reason.code === "blockers_unsatisfied" && reason.count !== undefined)
    return `Waiting on ${reason.count} prerequisite${reason.count === 1 ? "" : "s"}`;
  if (reason.code === "attempt_stopped_not_released") return "stopped attempt not released";
  return (reason.hold_reason ?? reason.code).replaceAll("_", " ");
}
