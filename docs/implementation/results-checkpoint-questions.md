# Checkpoint questions from Results

The assigned fallback is delivered: exact Results pages explain that comments are
feedback and link to the existing Decisions inbox in the result's project.
Ordinary comments, including “Looks good to me!”, remain `results.comment`.
No historical CP3 question or decision is changed.

## Missing authoritative contract

The pinned `results-feedback/v1/schema.json` `Detail`, `ResultProjection` and
`ResultRevision` expose result/project/task/attempt/report identities and the
exact result revision, but no checkpoint question identity or binding.
The pinned `dashboard-read/v1/schema.json` `QuestionItem` (question-inbox-1)
exposes decision ID/revision, project/workspace/task, question text, state,
answer and delivery, but no result/report identity or result revision.
The retained result metadata adapter likewise has no question binding.
A shared task ID cannot distinguish multiple checkpoints or result revisions.
Question text, comments, URLs, sentiment and capture-policy `gate_binding`
are not a defined question-to-result relation.

The missing read contract must provide a server-owned association between
project, result/report ID and immutable result revision and the exact question
`decision_id`/`decision_revision`, with defined absent, ambiguous, superseded
and unavailable states. A question read must confirm that association and its
current pending/answered state before offering an inline answer. No client
schema extension or URL parser can supply that authority.

Once that contract exists, the inline flow can reuse `freezeQuestionAnswer`
and the existing owner-only `questions.read`, `questions.answer` and
`dashboard.actions` capability checks. `question.answer` binds a decision and
its expected revision; its payload contains only operation ID, expected
revision and answer. The server retains authorization and revision checks.
An explicit owner action can copy the owner's posted comment into an editable
answer draft, followed by a separate Send answer action. Posting a comment
must never answer automatically. Pending/unknown stays pending until server
confirmation, a conflict preserves the draft for deliberate refresh, and
answered state must be re-read after refresh.

## Verification boundary

Results tests exercise feedback-only posting, absent linkage, a question URL
that cannot authorize answering, project-scoped Decisions navigation and a
superseded result revision. Questions tests cover explicit answers, pending until operation confirmation,
answered state after a fresh read, stale revision and authorization.
Inline status, reuse of posted feedback and inline persistence cannot be
verified or delivered without the association above; use Decisions meanwhile.

Visual reference: `10-results-desktop-v2.png` and `13-results-mobile-v2.png`.
The delivered subset is a compact explanatory paragraph on exact Results pages,
using existing typography and navigation. Full Results visual acceptance and
live owner qualification remain outside this fallback increment. Desktop/phone
browser checks were attempted with `tests/results-checkpoint.spec.ts`, but
Chromium could not launch because `libglib-2.0.so.0` is missing in this sandbox.
No rendered captures or visual acceptance are claimed.
