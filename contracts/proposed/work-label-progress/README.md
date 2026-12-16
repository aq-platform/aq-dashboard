# Work label filters and label progress

Status: verified against published AQ Server #572 at `ec2f4a7e854379950d935d76fd1daf8e896ed8a2` (2026-12-16). The historical `proposed/` path is retained for existing imports. Source: `protocol/human-graph/v1/README.md`, “Label filters” and “Label progress”, plus `crates/aq-human-work/src/label_progress.rs` and `crates/aq-server/tests/it_dashboard/human_work/labels.rs` in the approved read-only Server checkout. This comparison establishes wire compatibility; live deployment evidence is recorded separately in [the follow-up evidence](../../../docs/implementation/work-label-contract-follow-up.md).

Prerequisite: aq-graph #19 (merged as `8e2f7d4866108bf1cb4ea919f52ea528b8549233`), `POST /v1/label-progress`.

## Requests the dashboard sends

| Read | Request |
| --- | --- |
| All-project Work list | `GET /api/human/work/tasks?limit=50[&q=][&state=][&cursor=]&label=<label>` |
| Project Work list | `GET /api/human/projects/{project}/tasks?limit=25[&q=][&cursor=]&label=<label>` |
| Label summary on Work | `GET /api/human/work/label-progress?label=<label>[&project_id=<project>]` |
| Label progress view | `GET /api/human/work/label-progress?label_prefix=<prefix>[&open_only=true]&limit=100` |

Plain `q` searches are a union of title/body text and exact label membership on Graph versions supporting label search. `label` is an exact membership filter, combined with `q`, state and pagination before server counts. Project `q` + `label` search pages may be short or empty with a continuing cursor. Both list envelopes stay unchanged. Project rows include `labels`; compact all-project rows do not, so those rows cannot offer label chips. Project task rows and the inspector can offer chips from their Graph labels. No extra detail reads are made to invent chips.

Labels are opaque: 1–128 UTF-8 bytes and no control characters. The label adapter never trims or folds them, and URL label parameters are validated before use. The Find tasks field trims outer whitespace from the submitted search term. Both list routes keep their existing response envelopes. The server applies the label filter; the dashboard never filters rows locally as a substitute. A project list row that lacks the requested label is a contract violation.

## Response: `human-work-label-progress-1`

`{ contract, groups, has_more, unavailable_projects }`. `unavailable_projects` is a count. Each group has:

| Field | Meaning |
| --- | --- |
| `label` | Graph label. An exact read returns at most that label; a prefix read only labels starting with the prefix |
| `task_counts`, `story_points` | Non-negative integers keyed by `draft`, `active`, `completed`, `canceled` |
| `unestimated_tasks` | Count of tasks without a valid estimate |
| `document_count`, `documents`, `documents_truncated` | Live knowledge documents carrying the label, `{ id, workspace_id, title, content_type }` |
| `percent_complete` | `{ by_count, by_points }`, each `100 * completed / (draft + active + completed)` without intermediate rounding, or `null` for a zero denominator |

The dashboard displays the server percentages, rounded to one decimal place for presentation only. An older or unavailable backend answers with the normal AQ error envelope, which the dashboard renders as its read-problem state.

## Verified bounds and differences

The adapter sends the published selector names and boolean `open_only=true`; the URL comment formerly said `1` and has been corrected. Progress supports optional `project_id`, exactly one selector, `limit` 1–100 (server default 50; prefix view requests 100), and `unavailable_projects` as a count. Server errors use the normal read-problem path; unsupported Graph label reads produce 503 rather than an unfiltered fallback.

All response fields above are verified, including nullable `content_type` and nullable unrounded percentages; canceled tasks are excluded from percentage denominators. The server additionally validates ordered groups, at most 20 documents per group, document titles at most 512 UTF-8 bytes, and consistent truncation. The adapter is more permissive for title length (1024 JavaScript characters), document count and some consistency constraints; it accepts the published valid responses. These are validation differences, not confirmed label-search failures; no speculative hardening is included. The server uses u64 totals; the adapter accepts safe JavaScript integers.

## Shared acceptance fixture

`tasks.json` holds the Graph-side rows: six live `group:alpha` tasks in the visible project, three completed `group:beta` tasks, an unlabelled task, a deleted alpha task and an alpha task in an unauthorized workspace, plus two alpha knowledge documents and the story-point precedence cases. Story points follow `points()` in `src/api/adapters/storyPoints.ts`: exactly one distinct valid `sp:N` label, otherwise native `aq:story_points`, otherwise unestimated.

| File | Request | Result |
| --- | --- | --- |
| `label-alpha.json` | `label=group:alpha` | counts 2/1/2/1, points 2/3/8/8, 1 unestimated, 40% by count, 8/13 ≈ 61.5% by points, 2 documents |
| `prefix-group.json` | `label_prefix=group:` | alpha and beta |
| `prefix-group-open.json` | `label_prefix=group:&open_only=true` | alpha only |

### Provenance and byte comparison

Server documents that these examples were copied from dashboard `9f54a24754bd2d6359799df198098d597a1d3f95`, `contracts/proposed/work-label-progress`. They are shared sample Graph rows and expected aggregates, not a capture of production task data. The Server pin above publishes them under `protocol/human-graph/v1/examples/work-label-progress`. A local byte comparison on 2026-12-16 matched all four files (also matching the supplied operator comparison):

| File | SHA-256 (same on both sides) |
| --- | --- |
| `tasks.json` | `6c218531f57a75f4d24b94d68fa9c021f78ccb82ebcdb026e034ad95a0a676a5` |
| `label-alpha.json` | `888fc01a2f64e37db55687fe4f7c5826523a6b7cfa84ae16d0f311fc0dea4b5a` |
| `prefix-group.json` | `85df0ba7f8ec7246b89f71fc591bd62eaeb101f74e788e5c34e340763dc3a820` |
| `prefix-group-open.json` | `888fc01a2f64e37db55687fe4f7c5826523a6b7cfa84ae16d0f311fc0dea4b5a` |

The examples serialize integral percentages as `40`; Rust can serialize them as `40.0`. These are equal JSON numbers and the adapter accepts either.
