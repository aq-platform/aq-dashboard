# Work label filters and label progress

Status: proposed. This is the interface agreed for parallel Server/Dashboard work. It is not evidence of a live AQ route. When the Server PR publishes its contract, align `src/api/adapters/labelProgress.ts` and these fixtures with it.

Prerequisite: aq-graph #19 (merged as `8e2f7d4866108bf1cb4ea919f52ea528b8549233`), `POST /v1/label-progress`.

## Requests the dashboard sends

| Read | Request |
| --- | --- |
| All-project Work list | `GET /api/human/work/tasks?limit=50[&q=][&state=][&cursor=]&label=<label>` |
| Project Work list | `GET /api/human/projects/{project}/tasks?limit=25[&q=][&cursor=]&label=<label>` |
| Label summary on Work | `GET /api/human/work/label-progress?label=<label>` |
| Label progress view | `GET /api/human/work/label-progress?label_prefix=<prefix>[&open_only=true]&limit=100` |

Labels are opaque: 1–128 UTF-8 bytes and no control characters. The dashboard never trims or folds them, and never sends an invalid one. Both list routes keep their existing response envelopes. The server applies the label filter; the dashboard never filters rows locally as a substitute. A project list row that lacks the requested label is a contract violation.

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

## Shared acceptance fixture

`tasks.json` holds the Graph-side rows: six live `group:alpha` tasks in the visible project, three completed `group:beta` tasks, an unlabelled task, a deleted alpha task and an alpha task in an unauthorized workspace, plus two alpha knowledge documents and the story-point precedence cases. Story points follow `points()` in `src/api/adapters/storyPoints.ts`: exactly one distinct valid `sp:N` label, otherwise native `aq:story_points`, otherwise unestimated.

| File | Request | Result |
| --- | --- | --- |
| `label-alpha.json` | `label=group:alpha` | counts 2/1/2/1, points 2/3/8/8, 1 unestimated, 40% by count, 8/13 ≈ 61.5% by points, 2 documents |
| `prefix-group.json` | `label_prefix=group:` | alpha and beta |
| `prefix-group-open.json` | `label_prefix=group:&open_only=true` | alpha only |
