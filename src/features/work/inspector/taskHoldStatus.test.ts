import example from "../../../../contracts/live/human-graph/examples/work.json";
import observations from "../../../../contracts/pinned/work-hold-observation/fixtures.json";
import { adaptHoldObservation } from "../taskHoldObservation";
import { adaptTaskWork } from "../taskReadiness";
import { taskHoldStatus } from "./taskHoldStatus";

const at = 1796083200000;
const end = at + 60_000;
const stopped = { ...example.data.readiness.reasons[0]!, code: "attempt_stopped_not_released" };
const resultId = "00000000-0000-0000-0000-000000000010";
const recorded = { attempt_id: stopped.attempt_id, result_id: resultId, code: "result_ready", message: "A result is recorded." };
const base = { freshness: "current", observed_at_ms: at - 1_000, valid_until_ms: end };

function read(observation?: unknown, reasons: unknown[] = [stopped], now = at, retained = false, recovery?: unknown) {
  const raw = { ...example, data: {
    ...example.data, hold_observation: observation, readiness: { ...example.data.readiness, reasons, recovery },
  } };
  const { data } = adaptTaskWork(raw, example.project.id, example.data.task_id);
  const readAt = typeof observation === "object" && observation !== null && "observed_at_ms" in observation
    && typeof observation.observed_at_ms === "number" ? observation.observed_at_ms : at;
  return taskHoldStatus(data, "finished", readAt, now, retained)!;
}

test.each([
  [observations.checks_progress, "automatic", "Delivering · 8 of 10 checks passed"],
  [observations.queue_position, "automatic", "Delivering · merge queue #3"],
  [observations.pr_link, "blocked", "Delivery blocked · PR branch missing"],
  [observations.decision, "waiting", "Awaiting review · owner approval"],
  [observations.dependency, "waiting", "Waiting on a task dependency"],
  [observations.recovery_session, "recovery", "Recovering result · attempt running"],
  [observations.retry_n_of_m, "recovery", "Recovering result · retry 2 of 3"],
  [observations.recovery_stalled, "blocked", "Recovery stalled · no retry scheduled"],
  [observations.result_capture, "neutral", "Waiting for result capture"],
  [observations.delivery_pending, "neutral", "Finishing · awaiting delivery"],
])("%j gets a reason-specific label and tone", (observation, tone, label) => {
  expect(read({ ...base, ...observation }).status).toMatchObject({ tone, label });
});

test("the pinned #546 fixture keeps its field names, values and nullable schedule", () => {
  expect(adaptHoldObservation(observations.checks_progress)).toMatchObject({
    code: "checks_running", freshness: "current", checks: { passed: 8, total: 10 },
    valid_until_ms: 1796083263000, pr_url: "https://forge.example/aq/repo/pull/42",
  });
  expect(adaptHoldObservation(observations.queue_position)).toMatchObject({ queue_position: 3 });
  expect(adaptHoldObservation(observations.retry_n_of_m)).toMatchObject({ retry: { number: 2, limit: 3 } });
  expect(adaptHoldObservation(observations.decision)).toMatchObject({
    decision_id: "00000000-0000-0000-0000-000000000007", decision_kind: "playbook",
  });
  expect(adaptHoldObservation(observations.dependency)).toMatchObject({ dependency_task_id: "00000000-0000-0000-0000-000000000008" });
  expect(adaptHoldObservation(observations.recovery_session)).toMatchObject({ recovery_session_id: "00000000-0000-0000-0000-000000000005" });
  expect(adaptHoldObservation(observations.recovery_stalled)).toMatchObject({ next_retry_at_ms: null });
});

test("record capture, recording a result, and confirming delivery is the sole remaining step are distinct", () => {
  expect(read().status.label).toBe("Waiting for result capture");
  expect(read(undefined, [stopped, recorded]).status.label).toBe("Result recorded · awaiting delivery");
  expect(read({ ...base, code: "delivery_pending" }, [stopped, recorded]).status.label).toBe("Progress unconfirmed");
  expect(read({ ...base, code: "result_capture" }, [stopped, recorded])).toMatchObject({
    status: { tone: "neutral", label: "Progress unconfirmed" }, explanation: "AQ reported conflicting status evidence.",
  });
});

test("stale or retained progress is shown as last reported evidence", () => {
  const current = { ...base, code: "recovery_running", blocker_owner: "aq_worker" };
  for (const hold of [
    read({ ...current, freshness: "stale" }), read(current, [stopped], end), read(current, [stopped], at, true),
  ]) {
    expect(hold.status).toEqual({ label: "Progress unconfirmed", tone: "neutral" });
    expect(hold.last?.label).toBe("Recovering result · attempt running");
    expect(hold.observedAt).toBe(base.observed_at_ms);
  }
});

test("recovery requires positive evidence of a current attempt, scheduled retry, or stall with no retry", () => {
  for (const facts of [
    { code: "recovery_running", valid_until_ms: undefined },
    { code: "recovery_retry_scheduled", next_check_at_ms: end },
    { code: "recovery_retry_scheduled", next_retry_at_ms: at - 1 },
    { code: "recovery_stalled" },
    { code: "recovery_stalled", next_retry_at_ms: end },
  ]) expect(read({ ...base, ...facts }).status.tone).toBe("neutral");
});

test("unknown or conflicting observation fields keep the rest of the work read usable", () => {
  const missing = read({ code: "future_step", freshness: "current", pr_url: "javascript:void(0)" });
  expect(missing).toMatchObject({ status: { label: "Progress unconfirmed" }, explanation: "AQ reported conflicting status evidence." });
  expect([missing.observedAt, missing.finishedAt, missing.evidence?.pr_url]).toEqual([undefined, undefined, undefined]);
  const checks = read({ ...base, code: "checks_running", checks: { passed: 11, total: 10 } });
  expect(checks.status.tone).toBe("neutral");
  expect(checks.explanation).toBe("AQ reported conflicting status evidence.");
  expect(read({ ...observations.decision, decision_id: null }).status.tone).toBe("neutral");
  expect(read({ ...observations.dependency, dependency_task_id: "not-a-uuid" }).status.tone).toBe("neutral");
  expect(read({ ...observations.queue_position, pr_url: "https://forge.example/aq/repo/pull/42?token=not-allowed" }).status.tone).toBe("neutral");
  expect(read("unavailable").status.tone).toBe("neutral");
});

test.each([
  [observations.checks_progress, "Delivering · 8 of 10 checks passed"],
  [observations.queue_position, "Delivering · merge queue #3"],
  [observations.delivery_pending, "Finishing · awaiting delivery"],
] as const)("specific delivery evidence takes precedence over effects reconciliation for %j", (observation, label) => {
  const current = { ...base, ...observation, valid_until_ms: end };
  for (const action of ["reconcile_worker_effects", "reconcile_delivery_effects"]) {
    const recovery = { owner: "aq_worker", action, next_check_at: new Date(end).toISOString() };
    const hold = read(current, [stopped], at, false, recovery);
    expect(hold.recovery?.action).toBe(action);
    expect(hold.status.label).toBe(label);
    expect(read(current, [stopped], end, false, recovery).status.label).toBe("Progress unconfirmed");
    const owner = { ...recovery, owner: "project_owner", open_decision: { id: resultId, kind: "review" } };
    expect(read(current, [stopped], at, false, owner).status.label).toBe("Waiting on you");
  }
});

test("a task waiting for a compatible workspace has no result to recover", () => {
  const { data } = adaptTaskWork(example, example.project.id, example.data.task_id);
  const reason = { code: "hosted_workspace_capacity_unavailable", message: "Waiting for a qualified worker." };
  const held = { ...data, state: "held" as const, execution: null, reasons: [reason] };
  expect(taskHoldStatus(held, null, at, at, false)?.status).toEqual({
    label: "Waiting for workspace capacity", tone: "neutral", actor: undefined, reason,
  });
});
