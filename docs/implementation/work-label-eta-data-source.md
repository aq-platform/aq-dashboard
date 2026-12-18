# Selected Work label ETA: authorized source and remaining prerequisite

Task `9bdfe72f-065d-4a56-9dd9-b89a6e075403`, checked December 18, 2026.
The ETA is not implemented: the published read supports label history but does
not supply the required project-wide fallback. No runtime source has changed.

## Approved source

Owner comment `3f9b7e21-5c4a-4d8e-b2f1-6a0c9e3d7b45` approves aq-server
`6c8d2cac1d5ed14cc96860dd3b605bb79c893c5d` (PR #915, completed prerequisite
`6eb9eb91-a45a-4030-ae90-3f765b853592`). Owner comment
`435821ed-338c-4df4-8fb0-1dbd91b1aa6e` relays the authoritative
`protocol/human-graph/v1/README.md` and `label-durations.schema.json` semantics.
No further pin approval is needed. The former missing-contract-text blocker is
resolved; the separate fallback gap below remains.

`GET /api/human/work/label-durations?project_id=<uuid>&label=<exact label>`
(command `task.label_durations`) is Owner only (viewers receive 403).
Clients must pin `contract == "human-work-label-durations-1"`. Both parameters
are required; unknown or missing parameters receive 400. Labels are exact,
1–128 UTF-8 bytes without control characters, without trimming or case folding.
There is no prefix form or cross-project aggregation. Project disappearance
receives 409; missing Graph, missing label capability or unavailable Graph reads
receive 503. This is an unavailable read, not evidence of no history.

Membership covers every non-deleted task with that exact label in the project's
Graph workspace, including retired tasks. More than 2000 tasks receives 503.
Points use exactly one distinct `sp:N` label (1–1000), otherwise native
`aq:story_points` (1–1000), otherwise unestimated. These are the task membership
and estimate values of the read; the contract does not promise historical
point or label snapshots.

## Completion duration semantics and bounds

- Times come exclusively from Graph lifecycle history, at most five pages of
  200 entries per task. Generic `updated_at`, revisions and attempt durations
  never supply start or completion times.
- `started_at` is the first created/transitioned entry into active.
  `completed_at` is the newest state change, which must be a created/transitioned
  entry into completed. Restores provide lifecycle state but do not establish
  a measured start or final completion. Deleted events are skipped.
- UTC RFC 3339 timestamps include microseconds. `duration_seconds` is whole
  elapsed seconds from first start to final completion, excluding initial draft
  waiting. `active_seconds` counts only time in active between those endpoints.
  Reopened samples entered completed more than once; elapsed time includes the
  intervening non-active periods. Open reopened tasks are remaining, not samples.
- Completed tasks without usable history are classified as `no_recorded_start`,
  `no_recorded_completion`, `history_truncated` or `unusable_history` (legacy
  state changes or out-of-order changes). Duplicate sequences or malformed
  entries cause 503.
- At most 100 completed tasks are read, chosen by most recent `updated_at`.
  This field selects candidates only. Other completed tasks are `completed.not_read`.
  `completed.tasks` equals measured plus the four unmeasured counts plus not_read.
  Samples have task ID, nullable story points, start/completion timestamps,
  elapsed/active seconds and reopened flag; they are ordered by completion then
  task ID. Their count equals measured.
- Aggregate date range and mean/median elapsed duration cover all measured
  samples (null without samples). Even-count medians average the middle pair.
  Per-point rates include only estimated samples: `seconds_per_point` equals
  `estimated_duration_seconds / estimated_story_points`, with a corresponding
  active-time rate. Both are null without estimated samples. Unestimated samples
  contribute to the overall date range and duration statistics, not point rates.
- `remaining` contains draft+active task count, story points and unestimated
  task count. Completed and canceled tasks do not contribute. Remaining points
  agree with label progress draft+active sums. AQ supplies no ETA itself.

The existing [label progress contract](../../contracts/live/human-graph/README.md)
remains authoritative for displayed percentages, counts and filters. Its
`unestimated_tasks` spans states and cannot substitute for remaining unestimated
counts. Existing task history and Results feeds do not supply an alternative
published project-wide duration metric.

## Unresolved project-wide fallback

The task requires same-label/project preference and project-wide fallback when
the label sample is insufficient. The approved endpoint always requires an
exact, nonempty label, and all its samples and aggregates belong to that label.
Omitting the label, using a wildcard, requesting a made-up universal label, or
combining unrelated labels would invent semantics. No published project-wide
completion-duration read was supplied by the handoff. The all-project Work
view also cannot obtain a single ETA from this project-only contract without
an authorized project enumeration and explicit combination rule.

Sent a scoped request to the global supervisor using `aq message send --to
supervisor --json`: message `219ff89c-1e38-40d5-8989-4cf0e0fa47e6`, operation
`cf348f06-90c8-41d5-a0c2-b8d90b4316a5`, conversation
`ea5785f9-3da2-4bf4-8f64-e9558147b2f3`. It requests the published project-wide
read or an aq-server prerequisite with a real dependency. The acknowledgement
is queued, not proof of delivery or a dependency edge. No new dependency or
response was available at the inbox check. No server workspace was requested.

Implementation needs that read before choosing and testing the minimum usable
sample, point-based rate, deterministic unestimated-task assumption, fallback
and all-project policy. No wire fields, wildcard behavior, or duration samples
have been guessed. Per the task instruction to stop when it cannot be done as
written, no incomplete runtime ETA was added.

## Retained source verification

The retained 113-line documentation addition was already present. Reconstructing
its binary Git patch from those exact bytes matched supplied SHA-256
`7922a80b398dfee7cb53c764f76930f694e3fd569df9329f1684b0b9f500b9be`.
No reapplication was necessary. This document supersedes the predecessor's
missing-contract-text findings and distinguishes them from the remaining
project-wide read gap. Focused regression results are reported in this attempt's
final result; they do not verify an ETA implementation.
