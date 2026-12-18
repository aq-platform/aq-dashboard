# Selected Work label ETA: source, calculation and handoff history

Task `9bdfe72f-065d-4a56-9dd9-b89a6e075403`, December 18, 2026.

## Authorized sources and completed prerequisite

Label history: `GET /api/human/work/label-durations?project_id=<uuid>&label=<exact label>`,
contract `human-work-label-durations-1`, published by aq-server PR #915 at
`6c8d2cac1d5ed14cc96860dd3b605bb79c893c5d`. Owner comment
`435821ed-338c-4df4-8fb0-1dbd91b1aa6e` supplies its authoritative schema/semantics.

Project fallback: `GET /api/human/work/project-durations?project_id=<uuid>`,
contract `human-work-project-durations-1`, published by PR #919 at approved pin
`dac328794da608e465fe43b183198a403c5abc9e`. Owner question
`2b42177f-9936-4031-ab34-558b18952f5a`, answered revision 2 (receipt
`ffa555adc3a5fe34300fc505124d133e0291487fdb20bdab3101289e6a7d1beb`), relays
`protocol/human-graph/v1/README.md` “Project durations”,
`project-durations.schema.json`, and `commands.json` from that pin.

That answer confirms the real Server prerequisite `78f5c4e8` completed on
December 18, 2026 (completion operation `987e8454-f523-4da3-9068-498c7e080361`),
with PR #919 merged, green merge CI and production deployed at the approved pin.
Owner receipt `17cc0f32-3d95-4b30-9a97-0253ea07dd3a` approves consuming it.
Coordination requests were messages `d1dacd4c-0530-4733-8aff-728c7b5381d3` and
`3af2d3ed-648c-485e-84ff-837a81e7fc4b`; the answered question resolves their
contract-text gap. No additional server change is required for the ETA.

Both reads use the owner HTTP routes. The project read takes only a required,
nonzero project UUID; label, label_prefix, scope and other extra parameters are
invalid. Viewers receive 403; ownership/binding changes during a read receive
409; missing Graph, failed/inconsistent reads or more than 2000 tasks receive
503. These failures are read problems, never evidence of no history.

The project response has exactly `contract`, `project_id`, `remaining`,
`completed`, `aggregate`, and `samples`, with **no label field**. Its nested
fields, units, sample bounds and lifecycle rules are identical to label durations.
It includes all non-deleted tasks in the project, including retired and unlabeled
tasks. The adapter pins each contract and checks the requested project/exact label,
sample IDs, timestamps, durations, points and measured sample count before use.
It extracts remaining work and individual samples; ETA does not use aggregate
statistics that include unestimated history in their date range.

## Completion measurements

Times come exclusively from Graph lifecycle history, bounded to five pages of
200 entries per completed task. Start is the first created/transitioned entry into
active; completion is the final state change, which must be created/transitioned
into completed. Restores do not establish measured starts/completions. Whole
`duration_seconds` measures elapsed time from first active to final completion,
excluding initial draft waiting. Reopened samples include intervening gaps;
`active_seconds` excludes non-active time and is not the ETA rate.

At most 100 completed task histories are read, selected by most recent updated_at;
updated_at only selects candidates and never supplies a completion timestamp.
Unmeasured history reasons and completed.not_read remain excluded. Story points
and label membership reflect the current read, not historical snapshots. The
original detailed lifecycle and bound semantics are retained below.

## Calculation and presentation

A usable sample has points and a strictly positive measured elapsed duration.
Require at least three usable completed tasks. Prefer samples from the exact label
and project; otherwise request project-wide history with only project_id. Never
combine overlapping label/project samples. Skip fallback when local history is
sufficient or no tasks remain. Empty or insufficient history in both reads shows
“ETA: not enough data”; a failed read uses the existing read-problem component
and retry. No estimated historical points means no supported estimate, even when
count-only history exists.

Rate = sum(duration_seconds) / sum(story_points) over the chosen usable sample.
Remaining work always comes from the label: remaining.story_points plus
remaining.unestimated_tasks times the median points of the chosen usable sample.
Even-count medians average the middle two values. The hint discloses this assumption
whenever unfinished unestimated tasks exist. No remaining tasks means
“ETA: 0 — all done”, without needing history. Completed and canceled tasks do
not contribute to remaining work.

The hint reports usable sample count, earliest/latest completion dates in UTC and
label/project fallback source. Unestimated and zero-duration historical samples
are excluded from both the rate and its displayed range. Round up to minutes,
hours or 24-hour days. This is summed elapsed work, not a calendar deadline or a
staffing/parallel execution forecast.

The existing label progress read stays authoritative for displayed progress and
filters. Search/state filters do not change label remaining work. Scoped query
keys include session context, project and exact label, without a previous-scope
placeholder. Refresh progress also refreshes ETA; duration errors preserve the
progress display and task rows. Basis text stays visible when progress details
are collapsed, using existing wrapping/meta styles from Work reference
`02-work-explorer-v3.png`.

All-project Work shows “not enough data — select a project”. The duration reads
are project-scoped; the browser does not synthesize a cross-project rate or use a
page of tasks as complete membership. No label means no ETA or duration request.

Focused regression tests cover calculation, scoping, fallback HTTP parameters,
no history/points, all done, errors/retry, label switching and existing filters.
Desktop/phone visual review and deployed-browser checks remain unverified because
this sandbox has no browser. The increment is the selected-label summary only;
full-page visual acceptance is not claimed.

## Source integration and retained work

The retained retry patch SHA-256 was independently verified as
`d7645cceabf446192445878c913d24291bf6b9d624621f9e79a208b4b0459468`;
its source was already present byte for byte. AQ's startup note says it integrated
main `213a5f03580c39326ad27effc74f7484870771a1` cleanly. Offline Git history is not
mounted. The supplied tree and final diff were reviewed; no local merge, commit
or publication was attempted.

AQ listed aq-server as a read-access source target, but the attempt's read-only
schema-source request was rejected (operation
`4707cac1-547c-48a5-84e6-c8e83e54b879`, HTTP 403, “workspace request credential
changed”). No sibling source was mounted and the request was not retried. The
owner's subsequent authoritative contract relay supplied the needed information.

## Historical predecessor findings (superseded)

The following retained findings describe the earlier attempts before the project
contract was supplied. The current implementation and sources are documented above.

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
