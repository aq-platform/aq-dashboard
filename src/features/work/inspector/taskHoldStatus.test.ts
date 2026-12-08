import example from "../../../../contracts/live/human-graph/examples/work.json";
import { adaptTaskWork } from "../taskReadiness";
import { taskHoldStatus } from "./taskHoldStatus";

const at = Date.parse(example.observed_at);
const end = at + 60_000;
const stopped = { ...example.data.readiness.reasons[0]!, code: "attempt_stopped_not_released" };
const resultId = "00000000-0000-0000-0000-000000000010";
const recorded = { attempt_id: stopped.attempt_id, result_id: resultId, code: "result_ready", message: "A result is recorded." };
const base = { freshness: "current", observed_at_ms: at - 1_000, valid_until_ms: end };

function read(observation?: unknown, reasons: unknown[] = [stopped], now = at, retained = false) {
  const raw = { ...example, data: {
    ...example.data, hold_observation: observation, readiness: { ...example.data.readiness, reasons },
  } };
  const { data } = adaptTaskWork(raw, example.project.id, example.data.task_id);
  return taskHoldStatus(data, "finished", at, now, retained)!;
}

test.each([
  [{ code: "checks_running", checks: { passed: 8, total: 10 } }, "automatic", "Delivering · 8 of 10 checks passed"],
  [{ code: "merge_queued", queue_position: 3 }, "automatic", "Delivering · merge queue #3"],
  [{ code: "branch_missing" }, "blocked", "Delivery blocked · PR branch missing"],
  [{ code: "owner_approval" }, "waiting", "Awaiting review · owner approval"],
  [{ code: "task_dependency", dependency_task_id: resultId }, "waiting", "Waiting on a task dependency"],
  [{ code: "recovery_running" }, "recovery", "Recovering result · attempt running"],
  [{ code: "recovery_retry_scheduled", retry: { number: 2, limit: 3 }, next_retry_at_ms: end }, "recovery", "Recovering result · retry 2 of 3"],
  [{ code: "recovery_stalled", next_retry_at_ms: null }, "blocked", "Recovery stalled · no retry scheduled"],
  [{ code: "result_capture" }, "neutral", "Waiting for result capture"],
  [{ code: "delivery_pending", successful_result_id: resultId }, "neutral", "Finishing · awaiting delivery"],
])("%j gets a reason-specific label and tone", (observation, tone, label) => {
  expect(read({ ...base, ...observation }).status).toMatchObject({ tone, label });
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
  expect(missing).toMatchObject({ status: { label: "Progress unconfirmed" }, explanation: "AQ has not confirmed the current step." });
  expect([missing.observedAt, missing.finishedAt, missing.evidence?.pr_url]).toEqual([undefined, undefined, undefined]);
  const checks = read({ ...base, code: "checks_running", checks: { passed: 11, total: 10 } });
  expect(checks.status.tone).toBe("neutral");
  expect(checks.explanation).toBe("AQ reported conflicting status evidence.");
  expect(read("unavailable").status.tone).toBe("neutral");
});
