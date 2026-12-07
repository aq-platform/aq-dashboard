import { isRecord, timestampMs } from "../../api/adapters/contract";
import { validGraphId } from "../../api/adapters/humanGraph";
import { openEnumValue, text } from "./taskWorkFields";

// Optional owner-read extension. See contracts/proposed/work-hold-observation.md.
export type HoldObservation = {
  code?: string;
  freshness?: "current" | "stale";
  message?: string;
  blocker_owner?: string;
  observed_at_ms?: number;
  valid_until_ms?: number;
  implementation_finished_at_ms?: number;
  next_check_at_ms?: number | null;
  next_retry_at_ms?: number | null;
  checks?: { passed: number; total: number };
  queue_position?: number;
  retry?: { number: number; limit: number };
  pr_url?: string;
  decision_id?: string;
  decision_kind?: "review" | "playbook";
  dependency_task_id?: string;
  recovery_session_id?: string;
  successful_result_id?: string;
  inconsistent?: true;
};

const integer = (v: unknown, minimum: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= minimum;

const timestamp = (v: unknown) => timestampMs(v) ? v : undefined;

function optionalTime(v: unknown) {
  return v === null ? null : timestamp(v);
}

function pair(raw: unknown, valueKey: string, limitKey: string, minimum: number) {
  if (!isRecord(raw)) return undefined;
  const value = raw[valueKey], limit = raw[limitKey];
  if (integer(value, minimum) && integer(limit, 1) && value <= limit) return { value, limit };
}

function pullRequestUrl(raw: unknown) {
  if (!text(raw, 2048)) return undefined;
  try {
    const url = new URL(raw);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    return undefined;
  }
}

export function adaptHoldObservation(raw: unknown): HoldObservation | undefined {
  if (raw == null) return undefined;
  if (!isRecord(raw)) return { inconsistent: true };
  const checks = pair(raw.checks, "passed", "total", 0);
  const retry = pair(raw.retry, "number", "limit", 1);
  const queue = integer(raw.queue_position, 1) ? raw.queue_position : undefined;
  const observation: HoldObservation = {
    code: openEnumValue(raw.code) ? raw.code : undefined,
    freshness: raw.freshness === "current" || raw.freshness === "stale" ? raw.freshness : undefined,
    message: text(raw.message, 512) ? raw.message : undefined,
    blocker_owner: openEnumValue(raw.blocker_owner) ? raw.blocker_owner : undefined,
    observed_at_ms: timestamp(raw.observed_at_ms),
    valid_until_ms: timestamp(raw.valid_until_ms),
    implementation_finished_at_ms: timestamp(raw.implementation_finished_at_ms),
    next_check_at_ms: optionalTime(raw.next_check_at_ms),
    next_retry_at_ms: optionalTime(raw.next_retry_at_ms),
    checks: checks && { passed: checks.value, total: checks.limit },
    queue_position: queue,
    retry: retry && { number: retry.value, limit: retry.limit },
    pr_url: pullRequestUrl(raw.pr_url),
    decision_id: validGraphId(raw.decision_id) ? raw.decision_id : undefined,
    decision_kind: raw.decision_kind === "review" || raw.decision_kind === "playbook" ? raw.decision_kind : undefined,
    dependency_task_id: validGraphId(raw.dependency_task_id) ? raw.dependency_task_id : undefined,
    recovery_session_id: validGraphId(raw.recovery_session_id) ? raw.recovery_session_id : undefined,
    successful_result_id: validGraphId(raw.successful_result_id) ? raw.successful_result_id : undefined,
  };
  if ((raw.checks != null && !checks) || (raw.retry != null && !retry) || (raw.queue_position != null && !queue)) {
    observation.inconsistent = true;
  }
  return observation;
}
