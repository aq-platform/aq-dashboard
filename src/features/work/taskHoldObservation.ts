import { isRecord, timestampMs } from "../../api/adapters/contract";
import { validGraphId } from "../../api/adapters/humanGraph";
import { text } from "./taskWorkFields";

// Optional owner-read extension. See contracts/pinned/work-hold-observation.md.
export const HOLD_OBSERVATION_CODES = [
  "checks_running", "merge_queued", "branch_missing", "owner_approval", "task_dependency",
  "recovery_running", "recovery_retry_scheduled", "recovery_stalled", "result_capture", "delivery_pending",
] as const;
type HoldObservationCode = (typeof HOLD_OBSERVATION_CODES)[number];
const HOLD_OBSERVATION_OWNERS = [
  "aq_delivery", "delivery_policy_owner", "aq_scheduler", "aq_settlement", "aq_operator",
  "graph_workspace_admin", "project_owner", "graph_operator", "aq_graph_settlement", "installation_owner",
  "aq_worker", "aq_effects", "aq_git", "delivery_playbook", "project_supervisor",
  "repository_maintainer", "ci", "merge_queue",
] as const;
type HoldObservationOwner = (typeof HOLD_OBSERVATION_OWNERS)[number];

export type HoldObservation = {
  code: HoldObservationCode;
  freshness: "current" | "stale";
  message?: string;
  blocker_owner?: HoldObservationOwner;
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
};
export type AdaptedHoldObservation = Omit<HoldObservation, "code" | "freshness"> & {
  code?: HoldObservationCode;
  freshness?: "current" | "stale";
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
    if (["https:", "http:"].includes(url.protocol) && url.hostname && !url.username && !url.password && !url.search && !url.hash) return url.href;
  } catch {
    return undefined;
  }
}

export function adaptHoldObservation(raw: unknown): AdaptedHoldObservation | undefined {
  if (raw == null) return undefined;
  if (!isRecord(raw)) return { inconsistent: true };
  const code = HOLD_OBSERVATION_CODES.includes(raw.code as HoldObservationCode) ? raw.code as HoldObservationCode : undefined;
  const freshness = raw.freshness === "current" || raw.freshness === "stale" ? raw.freshness : undefined;
  const owner = HOLD_OBSERVATION_OWNERS.includes(raw.blocker_owner as HoldObservationOwner) ? raw.blocker_owner as HoldObservationOwner : undefined;
  const checks = pair(raw.checks, "passed", "total", 0);
  const retry = pair(raw.retry, "number", "limit", 1);
  const queue = integer(raw.queue_position, 1) ? raw.queue_position : undefined;
  const decisionId = validGraphId(raw.decision_id) ? raw.decision_id : undefined;
  const decisionKind = raw.decision_kind === "review" || raw.decision_kind === "playbook" ? raw.decision_kind : undefined;
  const dependencyTaskId = validGraphId(raw.dependency_task_id) ? raw.dependency_task_id : undefined;
  const recoverySessionId = validGraphId(raw.recovery_session_id) ? raw.recovery_session_id : undefined;
  const successfulResultId = validGraphId(raw.successful_result_id) ? raw.successful_result_id : undefined;
  const observation: AdaptedHoldObservation = {
    code,
    freshness,
    message: text(raw.message, 512) ? raw.message : undefined,
    blocker_owner: owner,
    observed_at_ms: timestamp(raw.observed_at_ms),
    valid_until_ms: timestamp(raw.valid_until_ms),
    implementation_finished_at_ms: timestamp(raw.implementation_finished_at_ms),
    next_check_at_ms: optionalTime(raw.next_check_at_ms),
    next_retry_at_ms: optionalTime(raw.next_retry_at_ms),
    checks: checks && { passed: checks.value, total: checks.limit },
    queue_position: queue,
    retry: retry && { number: retry.value, limit: retry.limit },
    pr_url: pullRequestUrl(raw.pr_url),
    decision_id: decisionId,
    decision_kind: decisionKind,
    dependency_task_id: dependencyTaskId,
    recovery_session_id: recoverySessionId,
    successful_result_id: successfulResultId,
  };
  if (!freshness
    || raw.message !== undefined && !text(raw.message, 512)
    || raw.blocker_owner !== undefined && !owner
    || raw.observed_at_ms !== undefined && !timestamp(raw.observed_at_ms)
    || raw.valid_until_ms !== undefined && !timestamp(raw.valid_until_ms)
    || raw.implementation_finished_at_ms !== undefined && !timestamp(raw.implementation_finished_at_ms)
    || raw.next_check_at_ms !== undefined && optionalTime(raw.next_check_at_ms) === undefined
    || raw.next_retry_at_ms !== undefined && optionalTime(raw.next_retry_at_ms) === undefined
    || raw.checks !== undefined && !checks
    || raw.retry !== undefined && !retry
    || raw.queue_position !== undefined && !queue
    || raw.pr_url !== undefined && !pullRequestUrl(raw.pr_url)
    || raw.decision_id !== undefined && !decisionId
    || raw.decision_kind !== undefined && !decisionKind
    || raw.dependency_task_id !== undefined && !dependencyTaskId
    || raw.recovery_session_id !== undefined && !recoverySessionId
    || raw.successful_result_id !== undefined && !successfulResultId
    || decisionId !== undefined && decisionKind === undefined
    || decisionKind !== undefined && decisionId === undefined
    || code === "checks_running" && observation.valid_until_ms === undefined
    || code === "merge_queued" && observation.valid_until_ms === undefined
    || code === "recovery_running" && observation.valid_until_ms === undefined
    || code === "task_dependency" && dependencyTaskId === undefined
    || code === "recovery_retry_scheduled" && !integer(observation.next_retry_at_ms, 1)
    || code === "recovery_stalled" && observation.next_retry_at_ms !== null
    || code === "delivery_pending" && successfulResultId === undefined) {
    observation.inconsistent = true;
  }
  return observation;
}
