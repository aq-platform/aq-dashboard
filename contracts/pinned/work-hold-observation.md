# Work hold observation for aq-server #546

Pinned from the merged aq-server #546 contract at merge commit
`3a2fae0a570b3264df4656e168fdb64581cfdafe` (2026-12-09). The source is the
owner-authorized `GET /api/human/projects/{project}/tasks/{task}/work` response
and its `human-graph-1` `HumanHoldObservation` schema. The optional object is
at `data.hold_observation`; its absence means that no applicable observation
was available and the existing readiness state, reasons and blockers remain
authoritative.

## Shape

The object is an object with no unknown wire fields. `code` and `freshness`
are required. All other fields are optional and omitted when unavailable;
`next_check_at_ms` and `next_retry_at_ms` may explicitly be `null`.

| Field | Type and contract |
| --- | --- |
| `code` | Required enum: `checks_running`, `merge_queued`, `branch_missing`, `owner_approval`, `task_dependency`, `recovery_running`, `recovery_retry_scheduled`, `recovery_stalled`, `result_capture`, `delivery_pending` |
| `freshness` | Required enum: `current` or `stale` |
| `message` | Optional string, at most 512 characters |
| `blocker_owner` | Optional owner/system enum from the existing hold-owner, retry-owner, recovery-owner and supervisor-follow-up enums, plus `repository_maintainer`, `ci` and `merge_queue` |
| `observed_at_ms`, `valid_until_ms`, `implementation_finished_at_ms` | Optional positive integer UTC epoch milliseconds |
| `next_check_at_ms`, `next_retry_at_ms` | Optional positive integer UTC epoch milliseconds or `null` |
| `checks` | Optional object `{passed: integer >= 0, total: integer >= 1}` with `passed <= total` |
| `queue_position` | Optional positive integer |
| `retry` | Optional object `{number: integer >= 1, limit: integer >= 1}` |
| `pr_url` | Optional HTTP(S) URL, at most 2048 characters, with a host and no credentials, query or fragment |
| `decision_id`, `dependency_task_id`, `recovery_session_id`, `successful_result_id` | Optional UUID strings |
| `decision_kind` | Optional enum `review` or `playbook`; required when `decision_id` is present |

The conditional requirements are:

- `checks_running`, `merge_queued` and `recovery_running` require
  `valid_until_ms`.
- `task_dependency` requires `dependency_task_id`.
- `recovery_retry_scheduled` requires a positive `next_retry_at_ms`.
- `recovery_stalled` requires `next_retry_at_ms: null`.
- `delivery_pending` requires `successful_result_id`.

The server binds delivery observations to the current result, holding attempt,
project and repository binding, tracked pull request and head. A missing
branch supersedes earlier check/queue evidence, and an outstanding owner
decision supersedes automatic work waiting behind it. Live forge observations
expire at their deadline; failed revalidation retains the original timestamp
and marks the observation stale. A dependency derived from the current Graph
read uses the Work envelope read time.

## Proposal differences

The proposal in `contracts/proposed/work-hold-observation.md` was an
integration design, not the wire contract. #546 makes `code` a closed enum and
`freshness` required, publishes the conditional requirements above, and
rejects PR URL query strings and fragments in addition to credentials. The
proposal's checkpoint `data.readiness.recovery` extension was not included in
#546 and remains a separate, unpinned proposal; it is not part of this
contract. The adapter therefore treats absent or malformed known observation
fields as unconfirmed and ignores unknown additive fields so older and newer
servers still fall back to generic held text safely.

The fixture in `contracts/pinned/work-hold-observation/fixtures.json` is
derived from #546's `protocol/human-graph/v1/examples/work-hold-observations.json`;
the retry-count case exercises the corresponding schema shape.
