import example from "../../../../contracts/live/human-graph/examples/work.json";

// Synthetic work-read receipts at the stopped-attempt checkpoint only. Each
// receipt retains the task version, project revision and exact holding attempt.
export const checkpointTime = Date.parse(example.observed_at);
export const nextCheck = checkpointTime + 60_000;
export const decisionId = "00000000-0000-0000-0000-000000000010";
export const recoveryFixtures = {
  worker: { owner: "worker", action: "reconciling_checkpoint", next_check_at: new Date(nextCheck).toISOString(), open_decision: null },
  supervisor: { owner: "supervisor", action: "inspect_checkpoint", next_check_at: new Date(nextCheck).toISOString(), open_decision: null },
  owner: { owner: "project_owner", action: "review_recovery", next_check_at: null, open_decision: { id: decisionId, kind: "review" } },
};

export function checkpointReceipt(recovery?: unknown) {
  return { ...example, data: { ...example.data,
    readiness: { ...example.data.readiness, recovery, reasons: [{
      code: "stopped_result_recovery_pending", attempt_id: example.data.execution.attempt_id,
      message: "The stopped attempt is waiting for checkpoint reconciliation.",
    }] },
  } };
}
