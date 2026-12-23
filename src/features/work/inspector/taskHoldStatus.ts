import type { AdaptedHoldObservation } from "../taskHoldObservation";
import type { HoldReason, TaskBlocker, TaskWork } from "../taskWork";
import { humanize } from "./common";
import { holdEvidence, startupNumbers } from "./taskStatusLabels";

type Tone = "queued" | "automatic" | "waiting" | "recovery" | "blocked" | "neutral";
type Status = { label: string; tone: Tone; actor?: string; reason?: HoldReason };
const unconfirmed: Status = { label: "Progress unconfirmed", tone: "neutral" };

const actors = new Map([
  ["aq_delivery", "AQ delivery"], ["delivery_policy_owner", "Delivery policy owner"], ["aq_worker", "AQ worker"],
  ["aq_scheduler", "AQ scheduler"], ["aq_effects", "AQ effects"], ["aq_operator", "AQ operator"],
  ["aq_settlement", "AQ settlement"], ["aq_graph_settlement", "AQ Graph settlement"],
  ["project_owner", "Project owner"], ["graph_workspace_admin", "Graph workspace admin"],
  ["worker", "AQ worker"], ["supervisor", "AQ supervisor"], ["aq_supervisor", "AQ supervisor"], ["owner", "Project owner"],
  ["graph_operator", "Graph operator"], ["ci", "CI"], ["merge_queue", "Merge queue"],
]);

function dependency(blocker?: TaskBlocker): Status {
  const name = blocker?.title;
  return { label: name ? `Waiting on ${name}` : "Waiting on a task dependency",
    tone: "waiting", actor: name ?? "Blocking task" };
}

function checksLabel(checks: AdaptedHoldObservation["checks"]) {
  return checks && `${checks.passed} of ${checks.total} checks passed`;
}

function observationStatus(o: AdaptedHoldObservation, blocker?: TaskBlocker): Status | undefined {
  const actor = o.blocker_owner && actors.get(o.blocker_owner) || undefined;
  switch (o.code) {
    case "checks_running": return { label: `Delivering · ${checksLabel(o.checks) ?? "checks running"}`, tone: "automatic", actor };
    case "merge_queued": return { label: `Delivering · merge queue${o.queue_position ? ` #${o.queue_position}` : ""}`, tone: "queued", actor };
    case "branch_missing": return { label: "Delivery blocked · PR branch missing", tone: "blocked", actor };
    case "owner_approval": return { label: "Awaiting review · owner approval", tone: "waiting", actor: actor ?? "Project owner" };
    case "task_dependency": return dependency(blocker);
    case "recovery_running": return { label: "Recovering result · attempt running", tone: "recovery", actor };
    case "recovery_retry_scheduled": return { label: o.retry ? `Recovering result · retry ${o.retry.number} of ${o.retry.limit}` : "Recovering result · retry scheduled", tone: "recovery", actor };
    case "recovery_stalled": return { label: "Recovery stalled · no retry scheduled", tone: "blocked", actor };
    case "result_capture": return { label: "Waiting for result capture", tone: "neutral", actor };
    case "delivery_pending": return { label: "Finishing · awaiting delivery", tone: "neutral", actor };
  }
}

const ownerAction = new Map([
  ["cancelled_attempt_holds_task", "Awaiting owner · cancelled attempt"],
  ["result_ready_no_delivery_policy", "Awaiting owner · delivery policy inactive"],
]);
const configurationBlock = new Map([
  ["role_disabled", "role disabled"], ["role_missing", "role missing"], ["level_missing", "intelligence profile missing"],
  ["startup_over_limit", "startup text over its limit"], ["platform_text_missing", "no platform text for its environment"],
  ["environment_missing_capability", "environment capability missing"], ["no_node_has_environment", "environment unavailable"],
]);
const settlementBlock = new Map([
  ["delivery_settlement_grant_required", "delivery authorization required"],
  ["graph_completion_identity_required", "Graph identity required"],
  ["graph_completion_permission_required", "Graph permission required"],
  ["graph_version_conflict", "Graph version conflict"],
  ["graph_completion_receipt_conflict", "Graph receipt conflict"],
]);
const stoppedHolds = new Set([
  "lineage_retry_budget_exhausted", "replacement_policy_retry_budget_exhausted", "task_sandbox_minutes_budget_exhausted",
  "stall_quarantined", "returns_exhausted",
]);
const pendingRecovery = new Map([
  ["hosted_workspace_capacity_unavailable", "Waiting for workspace capacity"],
  ["closure_does_not_prove_nonstart", "Launch closure unconfirmed"],
  ["closed_launch_settlement_pending", "Waiting for launch settlement"],
  ["stopped_result_recovery_pending", "Waiting for result capture"],
  ["launch_retry_backoff", "Waiting for launch retry"],
  ["owner_retry_pending", "Waiting for owner retry check"],
]);

function legacyStatus(work: TaskWork, ended: string | null): Status {
  const { holder, recorded } = holdEvidence(work);
  const reasons = work.reasons.filter(r => !holder || !r.attempt_id || r.attempt_id === holder);
  const byCode = (code: string) => reasons.find(r => r.code === code);
  for (const reason of reasons) {
    const actor = reason.blocker_owner && actors.get(reason.blocker_owner) || undefined;
    const config = configurationBlock.get(reason.code);
    if (config) return { label: `Start blocked · ${config}${reason.startup ? ` (${startupNumbers(reason.startup)})` : ""}`, tone: "blocked", actor: actor ?? "Project owner", reason };
    const settlement = settlementBlock.get(reason.code);
    if (settlement) return { label: `Settlement blocked · ${settlement}`, tone: "blocked", actor, reason };
  }
  const hold = reasons.find(r => r.code === "task_held" && r.hold_reason && stoppedHolds.has(r.hold_reason));
  const ownerRetry = byCode("owner_retry_pending");
  // An accepted owner retry supersedes the hold that led to it.
  if (hold && !ownerRetry) return { label: `Progress blocked · ${humanize(hold.hold_reason!).toLowerCase()}`, tone: "blocked", reason: hold };
  const approval = byCode("result_ready_no_delivery_policy") ?? (!ownerRetry ? byCode("cancelled_attempt_holds_task") : undefined);
  if (approval) return { label: ownerAction.get(approval.code)!, tone: "waiting", actor: "Project owner", reason: approval };
  const blocker = work.blockers.find(b => b.satisfied === false);
  if (blocker) return dependency(blocker);
  if (recorded) return {
    label: recorded.code === "result_ready" ? "Result recorded · awaiting delivery" : "Result recorded · awaiting settlement",
    tone: "neutral", actor: recorded.blocker_owner && actors.get(recorded.blocker_owner) || undefined, reason: recorded,
  };
  if (ownerRetry?.blocker_owner === "project_owner") {
    return { label: "Awaiting owner · retry authorization", tone: "waiting", actor: "Project owner", reason: ownerRetry };
  }
  const recovery = ownerRetry ?? reasons.find(r => pendingRecovery.has(r.code));
  if (recovery) return { label: pendingRecovery.get(recovery.code)!, tone: "neutral", actor: recovery.blocker_owner && actors.get(recovery.blocker_owner) || undefined, reason: recovery };
  const unconfirmed = byCode("attempt_finished_stop_unconfirmed");
  if (unconfirmed) return { label: "Waiting for stop confirmation", tone: "neutral", reason: unconfirmed };
  const stop = byCode("attempt_stopped_not_released");
  if (stop || ended && !["declined", "never_granted"].includes(ended.toLowerCase())) {
    return { label: "Waiting for result capture", tone: "neutral", reason: stop };
  }
  return { label: "Progress unconfirmed", tone: "neutral", reason: reasons[0] };
}

function inconsistent(o: AdaptedHoldObservation, work: TaskWork, readAt: number, blocker?: TaskBlocker) {
  const recorded = holdEvidence(work).recorded;
  return o.inconsistent || o.observed_at_ms !== undefined && o.observed_at_ms > readAt
    || o.implementation_finished_at_ms !== undefined && o.implementation_finished_at_ms > readAt
    || o.code === "checks_running" && o.checks && o.checks.passed === o.checks.total
    || o.code === "recovery_stalled" && o.next_retry_at_ms !== null
    || o.code === "result_capture" && (!!recorded || !!o.successful_result_id)
    || o.code === "delivery_pending" && (!o.successful_result_id || !!recorded && o.successful_result_id !== recorded.result_id)
    || o.code === "task_dependency" && (!o.dependency_task_id || blocker?.satisfied === true);
}

export function taskHoldStatus(work: TaskWork, ended: string | null, readAt: number, now: number, retained: boolean) {
  const o = work.holdObservation;
  if (work.state !== "held" && !(work.state === "running" && ended) &&
      !(work.state === "waiting" && (o || work.recovery || work.blockers.some(b => b.satisfied === false)))) return;
  const blocker = work.blockers.find(b => b.id === o?.dependency_task_id);
  const recovery = work.recovery;
  const recoveryOwner = recovery?.owner ? actors.get(recovery.owner) ?? humanize(recovery.owner) : undefined;
  const fallback = o ? observationStatus(o, blocker) : legacyStatus(work, ended);
  const ownerDecision = recovery?.open_decision && ["owner", "project_owner"].includes(recovery.owner ?? "");
  const recoveryStatus: Status | undefined = recovery && (recovery.owner || recovery.action) ? {
    label: ownerDecision ? "Waiting on you" : recovery.action ? `Recovery · ${humanize(recovery.action)}` : "Recovery pending",
    tone: ownerDecision ? "waiting" : "neutral",
    actor: recoveryOwner,
    reason: fallback?.reason,
  } : undefined;
  const delivery = o?.code === "delivery_pending" || o?.code === "checks_running" || o?.code === "merge_queued";
  const effects = recovery?.action === "reconcile_worker_effects" || recovery?.action === "reconcile_delivery_effects";
  const last = delivery && (effects || o?.code === "merge_queued") && !ownerDecision ? fallback : recoveryStatus ?? fallback;
  const volatile = o?.code === "checks_running" || o?.code === "merge_queued" || o?.code === "recovery_running";
  const stale = retained || o?.freshness === "stale" || o?.valid_until_ms !== undefined && o.valid_until_ms <= now;
  const missing = o && (!last || o.freshness !== "current" || volatile && !o.valid_until_ms ||
    o.code === "recovery_retry_scheduled" && (o.next_retry_at_ms ?? 0) <= now);
  const contradicts = o && inconsistent(o, work, readAt, blocker);
  const neutral = stale || missing || contradicts;
  return {
    status: neutral ? unconfirmed : last ?? unconfirmed,
    explanation: stale ? "The latest observation is out of date." : contradicts ? "AQ reported conflicting status evidence." :
      missing ? "AQ has not confirmed the current step." : undefined,
    last: neutral && !contradicts ? last : undefined,
    message: o?.message ?? last?.reason?.message ?? (recovery ? work.reasons[0]?.message : undefined),
    observedAt: o ? o.observed_at_ms : last?.reason?.recorded_at_ms ?? readAt,
    finishedAt: o?.implementation_finished_at_ms,
    checkAt: recovery ? recovery.next_check_at_ms : o ? o.next_check_at_ms : last?.reason?.next_check_at_ms,
    recovery,
    recoveryOwner,
    retryAt: o?.next_retry_at_ms,
    checks: checksLabel(o?.checks),
    queuePosition: o?.queue_position,
    evidence: o,
    blockers: work.blockers.filter(b => b.satisfied === false || b.id === o?.dependency_task_id),
  };
}
