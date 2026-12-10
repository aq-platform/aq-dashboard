# Contract fields read by the in-place question answer (Needs your attention)

Follow-up to task de3a7eb7 (PR #188, merged as `main` d98a6fda), acceptance criterion 4: every
server field read by the in-place question answer must be in the pinned or published server contract.

Scope: the fields the following read, and the adapter paths they call:

- `src/features/overview/AttentionQuestion.tsx`
- `src/features/overview/attentionCache.ts`
- `src/api/adapters/overview.ts` (`adaptOverview`, re-exported from `src/api/adapters/inspection.ts`) and `src/app/useRead.ts` (overview envelope)
- `src/api/adapters/questions.ts` (`adaptQuestion`)
- `src/features/decisions/questionAnswer.ts` (request), `src/features/actions/actionClient.ts` and `actionOperation.ts` (response), `src/features/decisions/questionAnswerState.ts` (dispositions and HTTP failures)
- `src/features/decisions/QuestionDetail.tsx` (`useAnswerCapability`, bootstrap capabilities)

Taken from the repository at `main` d98a6fda on 2026-12-10. No runtime code was changed.

## Contract files

| Short name | File | `api_version` | Provenance |
| --- | --- | --- | --- |
| READ-PINNED | `contracts/pinned/dashboard-read/v1/schema.json` | `dashboard-read-1` (envelopes); `question-inbox-1` (question reads, same schema) | aq-server 09ee5e98, sha256 4c44009e…; `contracts/pinned/dashboard-read/source.json` says it was copied from branch `feat/role-catalog` and is "not yet on main" |
| READ-G2 | `contracts/live/dashboard-read-g2/schema.json` | same as READ-PINNED | Byte-identical copy of READ-PINNED (same sha256 4c44009e…, aq-server 09ee5e98) |
| ACT-PINNED | `contracts/pinned/dashboard-actions/v1/schema.json` | `dashboard-actions-1` | aq-server 09ee5e98, sha256 4c850a63… |
| ACT-LIVE | `contracts/live/dashboard-actions/schema.json` | `dashboard-actions-1` | aq-server f0c2ae99, sha256 a1e1b0c2…; the `question.answer` request, `Envelope`, `Operation`, `ErrorEnvelope`, `EntityRef`, `Scope`, `Disposition` and `Recovery` definitions match ACT-PINNED exactly |
| PROPOSED | `contracts/proposed/question-options.md` / `.json` | adds fields to `question-inbox-1` and `question.answer` | **PROPOSED** for aq-server task 562a70cc; not a published server contract |

`contracts/live/schema.json` (live `dashboard-read-1`, aq-server 080fc6fb) caps `attention` at `maxItems: 0` and has no question-inbox definitions, so it defines none of the attention item fields below. The overview attention fields are defined only in READ-PINNED / READ-G2.

## 1. Overview read: `GET /api/v1/overview` (`dashboard-read-1`)

Read by `useRead` + `adaptOverview`; `AttentionQuestion.tsx` uses the attention item and `attentionCache.ts` changes the cached `attention` list and `counts.needs_you`.

| Field | Read by | Defined in (`$defs`) | Status |
| --- | --- | --- | --- |
| envelope `api_version` (`dashboard-read-1`), `server_time`, `scope`, `coverage`, `data` | `useRead` / `validateReadEnvelope` | READ-PINNED `Envelope2` (data `Overview`), `ApiVersion` | pinned |
| `data.counts.needs_you.value`, `.accuracy` | `adaptOverview`; `attentionCache.withoutItem` lowers `value` | READ-PINNED `Counts`, `Total` | pinned |
| `data.counts.running` / `ready` / `recovering` | `adaptOverview` (validated; kept unchanged by the cache) | READ-PINNED `Counts` | pinned |
| `data.attention[]` | `adaptOverview`; filtered by `attentionCache` | READ-PINNED `Overview.attention` → `AttentionItem` | pinned |
| `attention[].id` | `attentionCache` (`removeAttentionItem` by id) | READ-PINNED `AttentionItem.id` | pinned |
| `attention[].kind` (`question`) | `questionDecisionId` | READ-PINNED `AttentionKind` (enum includes `question`) | pinned |
| `attention[].subject.type` (`decision`), `.id` | `questionDecisionId` | READ-PINNED `EntityRef` | pinned |
| `attention[].subject.revision` | `reference()` in `adaptOverview` | READ-PINNED `EntityRef.revision` | pinned |
| `attention[].project.id`, `.label` (nullable) | `AttentionQuestionBody` (project label when it matches the question's `project_id`) | READ-PINNED `ProjectRef` | pinned |
| `attention[].title`, `reason`, `impact`, `since` | `adaptOverview` (row rendering, validated on the same path) | READ-PINNED `AttentionItem` | pinned |
| `attention[].action` (nullable), `.kind`, `.subject.type`, `.subject.id` | `questionDecisionId` (action subject fallback) | READ-PINNED `ActionDescriptor` (`kind`, `label`, `subject`) | pinned |
| `attention[].action.label` | `adaptOverview` (`typeof raw.label === 'string'` → offered) | READ-PINNED `ActionDescriptor.label` | pinned |
| `attention[].action.allowed` | `adaptOverview` (`raw.allowed === true` → offered) | none | **GAP: in no contract.** `ActionDescriptor` is `additionalProperties: false` with only `kind`, `label`, `subject` |
| `attention[].action.explanation` | `adaptOverview` (string or null) | none | **GAP: in no contract** (same reason) |

## 2. Question read: `GET /api/questions/decisions/{id}` (`question-inbox-1`)

Read by `useAttentionQuestion` → `adaptQuestion`. The item fields used in `AttentionQuestion.tsx` are marked "UI".

| Field | Read by | Defined in (`$defs`) | Status |
| --- | --- | --- | --- |
| `api_version` (`question-inbox-1`) | `questionHeader` | READ-PINNED `QuestionInboxDetail`, `QuestionInboxVersion` | pinned |
| `server_time_ms` | `questionHeader`; UI expiry check | READ-PINNED `QuestionInboxDetail` | pinned |
| `item` | `adaptQuestion` | READ-PINNED `QuestionInboxDetail.item` → `QuestionItem` | pinned |
| `item.kind` (`question`) | `question()` | READ-PINNED `QuestionKind` | pinned |
| `item.decision_id` | `question()`; UI (`data-attention-question`, cache invalidation, request subject) | READ-PINNED `QuestionItem` | pinned |
| `item.decision_revision` | `question()`; request subject revision, `expected_versions.decision` and `payload.expected_revision` | READ-PINNED `QuestionItem` | pinned |
| `item.state` (`pending` / `answered`) | `question()`; UI ("already answered") | READ-PINNED `QuestionState` | pinned |
| `item.project_id` | `question()`; UI project label; expected operation scope | READ-PINNED `QuestionItem` | pinned |
| `item.workspace_id` | `question()` (validated) | READ-PINNED `QuestionItem` | pinned |
| `item.task_id` | `question()`; UI task fallback (`Task <short id>`) | READ-PINNED `QuestionItem` | pinned |
| `item.task_title` (nullable) | `taskTitle()`; UI | READ-PINNED `QuestionItem` | pinned |
| `item.question` | `question()`; UI blockquote | READ-PINNED `QuestionItem` | pinned |
| `item.asked_at_ms` | `question()` (validated) | READ-PINNED `QuestionItem` | pinned |
| `item.expires_at_ms` | `question()`; UI expiry (`isQuestionExpired`) | READ-PINNED `QuestionItem` | pinned |
| `item.answer`, `item.answered_at_ms` | `answerFields()` (null while pending) | READ-PINNED `QuestionItem` | pinned |
| `item.delivery` (`wait` / `task_mail` + `message_id`) | `answerFields()` | READ-PINNED `QuestionDelivery` | pinned |
| `item.options[]` (`option_id`, `label`) | `options()`; UI choice buttons | PROPOSED (`question-options.md` "Read" table) | **PROPOSED ONLY.** `QuestionItem` is `additionalProperties: false` without `options` |
| `item.selected_option_id` | `selection()` (must be null while pending) | PROPOSED | **PROPOSED ONLY** |
| `item.result` (`result_id`, `revision`) | `resultLink()` (validated; not shown in Needs you) | PROPOSED | **PROPOSED ONLY** |

## 3. `question.answer` action: `POST /api/v1/actions` (`dashboard-actions-1`)

### Request (written by `freezeQuestionAnswer` / `freezeQuestionChoice`)

| Field | Defined in (`$defs`) | Status |
| --- | --- | --- |
| `operation_id` | ACT-PINNED / ACT-LIVE `ActionRequest` | pinned + live |
| `kind` = `question.answer` | `ActionRequest.oneOf[kind=question.answer]` | pinned + live |
| `subject` `{type: "decision", id, revision}` | `ActionRequest.subject` → `EntityRef` | pinned + live |
| `expected_versions.decision` | `ActionRequest.expected_versions` (string map) | pinned + live as a string map. The key name `decision` is not named in either schema or README; it comes only from the client's G1b comment in `questionAnswer.ts` |
| `payload.operation_id` | `question.answer` payload (`QuestionAnswer`) | pinned + live |
| `payload.expected_revision` | `QuestionAnswer` | pinned + live |
| `payload.answer` (1..16000) | `QuestionAnswer` | pinned + live |
| `payload.option_id` (choice question) | PROPOSED (`question-options.md` "Answer") | **PROPOSED ONLY.** `QuestionAnswer` is `additionalProperties: false`, requires `answer` and has no `option_id` |

### Response (read by `actionRequest` → `adaptActionOperation`, then `answerResult`)

| Field | Read by | Defined in (`$defs`) | Status |
| --- | --- | --- | --- |
| `api_version` (`dashboard-actions-1`) | `readActionResponse`, `unwrap` | ACT `Envelope`, `ActionVersion` | pinned + live |
| `data` | `unwrap` | ACT `Envelope.data` → `Operation` | pinned + live |
| `data.operation_id` | must equal the sent id | ACT `Operation` | pinned + live |
| `data.disposition` (`pending` / `confirmed` / `conflict` / `rejected` / `unknown`) | `answerResult`; `confirmed` removes the attention item | ACT `Disposition` | pinned + live |
| `data.request_digest` | validated | ACT `Operation` | pinned + live |
| `data.recovery` | validated | ACT `Recovery` | pinned + live |
| `data.subject_refs[]` (`type`, `id`, `revision`) | must match the decision subject | ACT `Operation`, `EntityRef` | pinned + live |
| `data.receipt_refs[]` | a `confirmed` operation must have one | ACT `Operation` | pinned + live |
| `data.affected_entities[]` | validated | ACT `Operation` | pinned + live |
| `data.created_at`, `data.updated_at` | validated | ACT `Operation`, `Timestamp` | pinned + live |
| `data.scope` (`project` + `project_id` = question `project_id`, or `all_authorized`) | `validScope` | ACT `Scope` | pinned + live |
| `data.current_versions` (optional) | validated | ACT `Operation` | pinned + live |
| `data.reason` (optional, `rejected` only) | validated | ACT `Operation` | pinned + live |
| `data.activation` | only checked for `task.activate.subtree`; must be absent here | none | not read for `question.answer` (shared path; noted only) |

### HTTP failures (`questionFailure`)

| Field | Defined in | Status |
| --- | --- | --- |
| HTTP status 400/401/403/404/409/413/422/426, 5xx | ACT fixtures `error-*.json` (pinned has 401/403/404/409/410/413/422/426/429/503) | pinned + live; the READMEs do not mention `question.answer`, so its per-status meaning is not stated in a contract |
| error envelope `request_id`, `code`, `message`, `retryable` (`isErrorEnvelope`; `message` shown for 403) | ACT `ErrorEnvelope` | pinned + live |

## 4. Bootstrap capabilities

| Capability | Used by | Defined in | Status |
| --- | --- | --- | --- |
| `questions.read` | `useAttentionQuestion` (the read is only made when offered) | READ-PINNED fixture `fixtures/bootstrap.json`, `check.py` | pinned (fixture/check, not a schema enum) |
| `dashboard.actions` | `useAnswerCapability` | READ-PINNED `fixtures/bootstrap.json`; ACT `fixtures/compatibility.json` | pinned |
| `questions.answer` | `useAnswerCapability` | READ-PINNED `fixtures/bootstrap.json`, `check.py` | pinned (fixture/check) |

## Gaps

1. **In no contract:** `attention[].action.allowed` and `attention[].action.explanation`, read by `adaptOverview`. The pinned `ActionDescriptor` is closed (`kind`, `label`, `subject`), so a conforming server never sends them. The question flow does not depend on them: it uses only `action.subject`.
2. **Proposed only** (`contracts/proposed/question-options.md`, aq-server task 562a70cc): `item.options`, `item.selected_option_id`, `item.result` on the question read, and `payload.option_id` on `question.answer`. The choice buttons in Needs you therefore depend on an unpublished contract. Against a pinned server, `options` is absent, so the free-text "Other" answer is shown. `AttentionQuestion.test.tsx` also takes its choice fixture from `contracts/proposed/question-options.json`.
3. **Pinned but not on aq-server main:** `contracts/pinned/dashboard-read/source.json` and `contracts/pinned/dashboard-actions/source.json` record aq-server 09ee5e98 on branch `feat/role-catalog`, "not yet on main". The `attention` item shape and `question-inbox-1` are only in that pinned copy (and its byte-identical READ-G2 copy), not in `contracts/live/schema.json`.
4. **Not named in a contract:** the `question.answer` expected-versions key `decision`, and the meaning of each HTTP status for `question.answer`. The schemas allow these shapes, but neither the pinned nor the live dashboard-actions README mentions `question.answer`.

No runtime behaviour was changed for these gaps.
