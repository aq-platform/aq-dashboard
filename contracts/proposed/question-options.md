# Creator-defined decision choices (PROPOSED)

**Status: PROPOSED. Written for aq-server task 562a70cc (server) and dashboard task 29038a7b. Not a published server contract.** The dashboard reads these fields when present and keeps working against servers that omit them. Example bodies: [`question-options.json`](question-options.json).

## Creation (server/CLI side)

When a decision (agent question) is created, the creator may pass an ordered list of 2–10 choices, each `{ option_id, label }`. `option_id` is stable (`^[a-z0-9][a-z0-9_-]{0,63}$`, unique within the question); `label` is the human-readable button text (1–200 UTF-8 bytes, unique ignoring case and surrounding space). The list order is the display order. Approve / Request changes is one possible set; any labels are allowed, for example Restore branch / Publish on a new branch / Drop change. A question asked without choices is a legacy free-text question.

The creator may also link the question to one exact result revision (`result_id`, `revision`). The dashboard has no decision-creation surface: agents create questions through the AQ agent API/CLI, so creation controls belong to the server task.

## Read: additions to `question-inbox-1` items

All optional; absent or `null` keeps today's behaviour.

| Field | Shape | Rule |
| --- | --- | --- |
| `options` | `null` or array of `{ option_id, label }` | 2–10 entries, creator's display order. |
| `selected_option_id` | `null` or string | `null` while pending and for free-text questions. Set to one of `options[].option_id` once a choice question is answered. |
| `result` | `null` or `{ result_id: uuid, revision: 64 hex }` | The authoritative link to one exact result revision. |

For an answered choice question, `answer` holds the chosen label as recorded at answer time, so existing readers still see prose; the dashboard displays the label of `selected_option_id`.

List filter: `GET /api/questions/decisions?state=open|closed&project_id=…&result_id=…&result_revision=…` returns only questions whose `result` is exactly that revision. Capability: `questions.result_link` (version 1). Without it the Results page shows the fallback link to Decisions instead of buttons.

## Answer: `question.answer` with a choice

Same kind, subject `{ type: "decision", id, revision }` and `expected_versions { decision: revision }`. For a choice question the strict payload is `{ operation_id, expected_revision, option_id }` (no answer text is required). For a legacy question it stays `{ operation_id, expected_revision, answer }`.

The server must:

- record `selected_option_id` and the label, bump the decision revision and wake the agent exactly as for a text answer;
- refuse with 422 an `option_id` that is not one of the question's choices, an `option_id` on a legacy question, or answer text on a choice question;
- refuse with 409 `stale_revision` when the question changed or was already answered (including a concurrent answer from another tab or the Results page);
- replay the same `operation_id` with the same bytes idempotently, and refuse it with 409 `id_conflict` when the bytes differ.

## Dashboard behaviour

- **Decisions** (`/decisions/{id}?kind=question`) and the **exact Results revision** (`/results/{result_id}/revisions/{revision}`, linked questions only) render one button per choice in order. The button's accessible name is the label. One click freezes and sends the choice; while it is in flight or unknown the other choices are disabled, so one view never sends two different choices.
- Confirmed: the question is re-read and shows "Your choice" with the label, the recorded choice ID and "Confirmed by AQ"; this is read from the server, so it survives a page refresh.
- Unknown (transport error, 5xx, 202): "Check status" looks up the operation and "Retry same choice" resends identical bytes.
- Refused (409/400/404/422): the choice is not recorded; "Refresh question" re-reads it. If another answer won, the refreshed question shows that recorded choice.
- Legacy questions keep the free-text form on both views.
- Results comments, image pins and feedback tasks stay available next to the buttons.
- Fallback (link to Decisions) only when the binding is unavailable: the server offers questions but not `questions.result_link`, or the linked read fails.
