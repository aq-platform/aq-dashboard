# Work hold observation for aq-server

Status for integration review. The pinned owner read currently supplies readiness, blockers, reasons and some check schedules. It omits the delivery and recovery observations below. The dashboard accepts the optional addition on the existing owner-authorized `GET /api/human/projects/{project}/tasks/{task}/work` response, as `data.hold_observation` in `HumanWork`.

The producer selects the current actionable reason using delivery, decision and recovery records for this task and the exact result or attempt they describe. A missing branch that prevents delivery takes precedence over a previous checks observation. A required approval that actually gates progress takes precedence over an automatic step waiting behind it. Keep the other reported reasons in `readiness.reasons` and dependencies in `readiness.blockers`. The read leaves Graph lifecycle and scheduler behavior intact. It omits `hold_observation` when there is no applicable observation.

| Field | Meaning |
| --- | --- |
| `code` | One of the states below, selected by the producer |
| `freshness` | `current` or `stale`, determined from the authoritative source |
| `message` | Optional plain-language observation, up to 512 characters |
| `blocker_owner` | Optional next actor. Reuse the existing reason enum and add `ci` and `merge_queue` for those systems |
| `observed_at_ms` | Optional UTC epoch milliseconds of the source observation |
| `valid_until_ms` | UTC epoch milliseconds after which the observation needs revalidation. Required for live checks, a merge queue entry or a running recovery attempt |
| `implementation_finished_at_ms` | Optional UTC epoch milliseconds of implementation completion, from the recorded event |
| `next_check_at_ms`, `next_retry_at_ms` | Optional UTC epoch milliseconds from the respective schedule. Explicit null means none scheduled. Omission means unavailable |
| `checks` | Optional `{ "passed": 8, "total": 10 }` for the observed required checks on the tracked PR head |
| `queue_position` | Optional positive integer position of that PR |
| `retry` | Optional positive integers `{ "number": 2, "limit": 3 }` for the scheduled retry and its budget |
| `pr_url` | Optional authorized HTTP(S) link to the tracked PR, without credentials |
| `decision_id`, `dependency_task_id`, `recovery_session_id` | Optional UUID references to an owner-visible decision, dependency task or recovery attempt's session. Dependency tasks are in the same project |
| `decision_kind` | `review` or `playbook` when a decision ID is supplied |
| `successful_result_id` | UUID of the recorded successful result, required for `delivery_pending` |

| Code | Evidence required |
| --- | --- |
| `checks_running` | Required checks on the tracked head are in progress |
| `merge_queued` | The tracked PR has a live merge queue entry. Include the observed check counts and position where available |
| `branch_missing` | The tracked PR branch was confirmed missing and delivery requires intervention |
| `owner_approval` | An outstanding owner decision gates progress |
| `task_dependency` | An outstanding task dependency gates progress. Include `dependency_task_id` |
| `recovery_running` | A recovery attempt is live |
| `recovery_retry_scheduled` | A recovery retry has a real future `next_retry_at_ms`. A reconciliation check alone does not qualify |
| `recovery_stalled` | Recovery is confirmed stopped and requires intervention. Include explicit null `next_retry_at_ms` |
| `result_capture` | The implementation attempt has stopped and a result has yet to be captured |
| `delivery_pending` | A successful result is recorded and delivery is the sole outstanding step |

If the source cannot confirm the current state, mark retained facts stale. Keep the original observation time and any known schedule. The read timestamp in the envelope is the time of the Work response. Use it only for facts computed by that read and never substitute it for an unavailable source observation.

Before promoting the addition to the pinned contract, publish the additive schema and server examples for checks to queue to branch loss, approval versus dependency, capture versus delivery, and recovery running to scheduled to stalled. Verify the binding on the exact task, result and attempt when their observations disagree.

## Checkpoint recovery readiness extension

Integration proposal for the server recovery-record ticket: the dashboard also
accepts optional `data.readiness.recovery` on the same work read. This is separate
from an attempt-running or retry observation: reconciliation and supervisor
inspection do not prove either one. The server should bind the recovery record to
the task version and holding attempt used by the work read, and only include an
owner decision while it is actually open and gates that recovery.

| Field | Meaning |
| --- | --- |
| `owner` | Next recovery actor: `worker`, `supervisor`, or `project_owner`. `aq_worker`, `aq_supervisor` and `owner` are accepted aliases; unknown actors remain readable |
| `action` | Current plain-language action, at most 512 characters; underscore-separated action codes are also readable |
| `next_check_at` | UTC RFC3339 timestamp (or epoch milliseconds) for the next inspection; null means none scheduled; absent means unavailable. This is never a retry schedule |
| `open_decision` | Null/absent, or `{ "id": "<decision UUID>", "kind": "review" }` (`playbook` also supported). This reference asserts that the decision is currently open |

Only a valid open decision with an owner actor produces “Waiting on you”. The
existing reason messages stay visible in the hold details. Older servers omit
this object and retain their existing labels and evidence. Unrecognized or
malformed optional fields do not invalidate the rest of the work read. Retained
reads remain unconfirmed, and an elapsed check is shown as a last reported time.

Synthetic adapter/component receipts live in
`src/features/work/inspector/taskRecovery.fixtures.ts`. They seed only the stopped
attempt checkpoint and retain the envelope's project revision and task version;
they do not replay the work that produced it. The wire shape remains proposed
until the server recovery-record ticket publishes its additive contract.
