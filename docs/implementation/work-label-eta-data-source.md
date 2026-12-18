# Selected Work label ETA: data-source prerequisite

## Retry status (December 18, 2026)

The owner receipt `3f9b7e21-5c4a-4d8e-b2f1-6a0c9e3d7b45`, revision 1,
approves aq-server main at `6c8d2cac1d5ed14cc96860dd3b605bb79c893c5d`
(PR #915) and names `human-work-label-durations-1`. It confirms server
prerequisite task `6eb9eb91-a45a-4030-ae90-3f765b853592` completed and result
`8aeeb5a5` accepted. Pin approval is resolved; no further pin approval is needed.

The retry's dashboard tree still contains no duration contract text, fixture,
or adapter. The receipt supplies neither endpoint/query details nor response
fields, timestamp semantics, or sample bounds. The scoped command
`aq task show 6eb9eb91-a45a-4030-ae90-3f765b853592 --json` returned HTTP 404;
`aq knowledge search human-work-label-durations-1 --json` returned no nodes.
This is a contract-access gap, not evidence that the published API lacks data.

Requested the authoritative contract text/example and prerequisite dependency
evidence from the global supervisor with `aq message send --to supervisor --json`
(message `d6a3859c-ad19-495f-adf6-afc64da586ce`, operation
`c949ff01-f9c2-400f-901a-e91f2c9b33fb`). AQ acknowledged it as queued; inbox
checks returned no reply. No server workspace was requested or read. The CLI's
wait registration requires a sealed lifecycle request; none was supplied, and
an empty registration request returned HTTP 400 `invalid_request` without
registering a wait. ETA implementation remains unfinished rather than guessing
the published wire contract or completion semantics.

Verified the retained patch SHA-256
`d47c89e772feed96476598194115dbd029c76f8cb4dc67166bd29200eb635864`
against its complete, already-present added file before this update. No patch
reapplication was necessary. This sandbox has no Git metadata; comparison with
`/aq/main` confirmed this document was the only retained source difference.

Retry verification:
`pnpm test -- src/features/work/LabelProgress.test.tsx src/api/adapters/labelProgress.test.ts src/features/work/taskWork.test.ts`
exited 0: 3 files, 59 tests passed. No ETA tests or runtime changes were added.
Dependencies and caches are under `/tmp`; no build or visual change was made.

The original investigation below records the predecessor's findings and missing
prerequisites at that time. Its publication/approval status is superseded by
the receipt above; its duration-source questions still require the actual
published contract text before implementation.

## Original investigation

Task `9bdfe72f-065d-4a56-9dd9-b89a6e075403`, checked 2026-12-18 against
dashboard baseline `213a5f03580c39326ad27effc74f7484870771a1`.

The ETA is **not implemented**. The authorized contracts do not define a usable
completed-ticket duration sample. This is a missing contract prerequisite, not
evidence that a project has no completion history. No endpoint, timestamp
interpretation, historical sample or ETA has been invented.

## Authorized sources checked

- [Human Graph contract](../../contracts/live/human-graph/README.md), “Label
  progress”: `GET /api/human/work/label-progress`, contract
  `human-work-label-progress-1`, supplies authoritative per-state task counts,
  story-point sums and percentages. It has no historical records or duration
  fields. `unestimated_tasks` counts across states; it cannot be used as the
  number of remaining unestimated tasks. Remaining estimated points are the
  draft plus active point sums; canceled points do not contribute.
- The same contract's “History timeline (X13)” documents
  `GET /api/human/projects/{project}/tasks/{task}/history`: paginated Graph
  events have a time and lifecycle changes can identify state transitions.
  Changes may be null or incomplete. The contract does not specify a duration
  metric, how reopened tasks contribute, or historical point/label values.
  Label changes have no from/to values. An event timestamp is not itself a
  completion duration, and a bounded history page is not a complete sample.
- [Graph node adapter](../../src/api/adapters/humanGraph.ts) exposes current
  labels, optional points, creation time and update time. Generic `updated_at`
  is not a completion timestamp; creation-to-update is not a valid substitute.
- [Results feed schema](../../contracts/pinned/results-feedback/v1/schema-feed.json),
  `DeliveredTask`, has `task_id`, `title`, `completed_at_ms`. It has neither a
  start timestamp nor story points. `ProgressEntry` has aggregate points and
  recent delivered tasks, not paired duration/point samples. Attempt/session
  execution time and worker process success do not establish task completion.

## Coordination and required decisions

Sent the global supervisor a scoped dependency request using `aq message send
--to supervisor --json` (message `7d3cb640-d461-4ba3-aec0-969efd2571a1`, operation
`9d29e40a-350f-4cac-93d9-e160623d0e6a`, recipient conversation
`ea5785f9-3da2-4bf4-8f64-e9558147b2f3`). AQ acknowledged it as queued. The request
asks the supervisor to coordinate with aq-server and create a real cross-project
prerequisite. A queued message is not a dependency edge or an approved contract.
No dependency ID or server contract has been supplied at this point.

Before implementation, the server owner must publish an authorized read or
confirm an existing supported read with these semantics:

1. Authoritative start/completion events, timestamp units, elapsed-time meaning
   (calendar, active, or another defined duration), and handling of reopened,
   canceled, missing, incomplete and invalid records.
2. Project identity, exact label membership semantics and usable point values
   for each completed record, including whether points/labels are historical
   snapshots or current values and the existing story-point precedence.
3. Sample window, ordering, pagination/bounds, completeness and unavailable
   project behavior, allowing an honest sample size and completion-date range.
4. Remaining unestimated counts or sufficient authorized remaining-ticket
   records to determine them without treating completed/canceled tasks as open.

The dashboard must then document and test a deterministic minimum sample size,
same-project/same-label preference, project-wide fallback, and unestimated-task
assumption. These are pending decisions, not a proposed wire contract. The
all-project view also requires a defined way to combine project-specific rates
without borrowing unrelated projects' history. No-history, no-points, all-done,
scoping and fallback tests must accompany the implementation. Existing server
percentages, filters, accessibility and read-problem behavior remain authoritative.

No runtime source or visual layout changed in this investigation. Existing
progress/filter regression results are recorded in the task result; they do not
verify an ETA implementation.
