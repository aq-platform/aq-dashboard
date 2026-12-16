/**
 * Mock-only F5 agent question fixtures (`?scenario=questions`). Every question says
 * "Fixture"; nothing here claims to be a real agent. Shapes follow the live question-inbox-1 read in
 * contracts/live/dashboard-read-g2/schema.json and the live `question.answer` action kind.
 */
import { http, HttpResponse } from "msw";
import operationFixture from "../../contracts/live/dashboard-actions/fixtures/operation-confirmed.json";
import type { Bootstrap } from "../api/wire/proposed";
import { FIXTURE_IDS, fixtureProject } from "./humanGraph";
import { fixtureDecisionId, SERVER_TIME_MS } from "./decisionFixtures";
import { FIXTURE_RESULTS } from "./results";

const HOUR = 3_600_000;
type Fixture = {
  kind: "question"; decision_id: string; decision_revision: string; state: "pending" | "answered";
  project_id: string; workspace_id: string; task_id: string | null; asked_by?: "global_supervisor"; task_title: string | null; question: string; asked_at_ms: number; expires_at_ms: number;
  answer: string | null; answered_at_ms: number | null; delivery: { kind: "wait" } | { kind: "task_mail" | "supervisor_inbox"; message_id: string } | null;
  /** PROPOSED (contracts/proposed/question-options.md). */
  options?: { option_id: string; label: string }[] | null; selected_option_id?: string | null; result?: { result_id: string; revision: string } | null;
};
export const fixtureQuestionId = (n: number) => fixtureDecisionId(0xa00 + n);
const pending = (n: number, task: string, question: string, askedHoursAgo: number): Fixture => ({
  kind: "question", decision_id: fixtureQuestionId(n), decision_revision: "1", state: "pending",
  project_id: fixtureProject.id, workspace_id: fixtureProject.workspace_id, task_id: task, task_title: null, question,
  asked_at_ms: SERVER_TIME_MS - askedHoursAgo * HOUR, expires_at_ms: SERVER_TIME_MS + (24 - askedHoursAgo) * HOUR,
  answer: null, answered_at_ms: null, delivery: null,
});
/** A question linked to one fixture result revision, in that result's project (proposed link). */
function linked(n: number, result: number, question: string): Fixture {
  const r = FIXTURE_RESULTS[result]!;
  return { ...pending(n, r.result.task_id, question, 2), project_id: r.result.project_id, result: { result_id: r.result.id, revision: r.revision.revision } };
}
export const FIXTURE_CHOICES = [
  { option_id: "restore_branch", label: "Restore branch" },
  { option_id: "publish_new_branch", label: "Publish on a new branch" },
  { option_id: "drop_change", label: "Drop change" },
];
/** `choices` (`?scenario=question-choices`) adds a three-choice and a legacy question, each linked to a fixture result revision. */
export function questionFixtures({ choices = false }: { choices?: boolean } = {}): Fixture[] {
  return [
    ...(choices ? [
      { ...linked(4, 0, "Fixture: the checkpoint branch diverged from main. How should this change be delivered?"), options: FIXTURE_CHOICES, selected_option_id: null },
      linked(5, 1, "Fixture: should the focus fix also cover the phone drawer, or ship as is?"),
    ] : []),
    pending(1, FIXTURE_IDS.replay, "Fixture: the replay log has two events with the same sequence number. Should I keep the first, keep the last, or stop and report the conflict?", 1),
    pending(2, FIXTURE_IDS.implement, "Fixture: may I rename `lease_expiry` to `lease_expires_at` in the public record, or must the old field name stay for one release?", 5),
    { ...pending(3, FIXTURE_IDS.lease, "Fixture: which branch should the lease contract change target?", 30), decision_revision: "2", state: "answered",
      answer: "Fixture: target main.", answered_at_ms: SERVER_TIME_MS - 20 * HOUR, delivery: { kind: "task_mail", message_id: fixtureQuestionId(90) } },
  ];
}

export const QUESTION_CAPABILITIES = ["questions.read", "questions.answer", "questions.result_link"] as const;
export function withQuestionFixtures(bootstrap: Bootstrap, supervisor = false): Bootstrap {
  const capabilities = supervisor ? [...QUESTION_CAPABILITIES, "questions.dismiss"] : QUESTION_CAPABILITIES;
  return { ...bootstrap, capabilities: [...bootstrap.capabilities.filter(c => !(capabilities as readonly string[]).includes(c.name)),
    ...capabilities.map(name => ({ name, version: "1", enabled: true }))] };
}

type AnswerRequest = { operation_id: string; decision: string; answer?: string; option?: string; expected?: string };
const refuse = (status: number, code: string, message: string) => HttpResponse.json({ request_id: "mock", code, message, retryable: false }, { status });
const operation = (request: AnswerRequest, q: Fixture) => HttpResponse.json({ ...operationFixture, data: { ...operationFixture.data, operation_id: request.operation_id, disposition: "confirmed",
    scope: { kind: "project", project_id: q.project_id }, subject_refs: [{ type: "decision", id: q.decision_id, revision: "1" }],
    receipt_refs: [{ type: "decision_receipt", id: q.decision_id, revision: q.decision_revision }], affected_entities: [{ type: "decision", id: q.decision_id, revision: q.decision_revision }], recovery: "none" } });

type Answer = { decision: string; answer?: string; option?: string };
function replayAnswer(replay: Answer, q: Fixture, request: AnswerRequest) {
  return replay.decision === q.decision_id && replay.answer === request.answer && replay.option === request.option ? operation(request, q) : refuse(409, "id_conflict", "This operation already recorded a different answer.");
}

function questionList(questions: Map<string, Fixture>, request: Request, dismissed: Set<string>) {
  const query = new URL(request.url).searchParams;
  const open = query.get("state") !== "closed", project = query.get("project_id");
  const result = query.get("result_id"), revision = query.get("result_revision");
  const items = [...questions.values()].filter(q => (q.state === "pending") === open && (!project || q.project_id === project)
    && (!open || result || dismissed.has(q.decision_id) === (query.get("dismissed_only") === "true"))
    && (!result || (q.result?.result_id === result && q.result.revision === revision)));
  return HttpResponse.json({ api_version: "question-inbox-1", server_time_ms: SERVER_TIME_MS, next_cursor: null, items });
}

function answeredQuestion(q: Fixture, request: AnswerRequest): Fixture {
  const choice = q.options?.find(o => o.option_id === request.option);
  return { ...q, state: "answered", decision_revision: "2", answer: choice ? choice.label : String(request.answer), answered_at_ms: SERVER_TIME_MS + 1_000,
    delivery: q.asked_by ? { kind: "supervisor_inbox", message_id: fixtureQuestionId(91) } : { kind: "wait" },
    ...(q.options ? { selected_option_id: choice!.option_id } : {}) };
}

/** A choice question takes exactly one of its own option IDs; a legacy question takes text only. */
function invalidContent(q: Fixture, request: AnswerRequest) {
  if (q.options) return request.answer !== undefined || !q.options.some(o => o.option_id === request.option);
  return request.option !== undefined || !request.answer;
}

async function readAnswer(request: Request): Promise<AnswerRequest | undefined> {
  const body = (await request.clone().json().catch(() => null)) as { operation_id?: string; kind?: string; subject?: { id?: string; revision?: string }; payload?: { answer?: string; option_id?: string; expected_revision?: string } } | null;
  if (body?.kind !== "question.answer" || !body.operation_id) return undefined;
  return { operation_id: body.operation_id, decision: String(body.subject?.id), answer: body.payload?.answer, option: body.payload?.option_id, expected: body.payload?.expected_revision };
}

async function answerQuestion(request: Request, questions: Map<string, Fixture>, answered: Map<string, Answer>) {
  const body = await readAnswer(request);
  if (!body) return undefined;
  const q = questions.get(body.decision);
  if (!q) return refuse(404, "not_found", "This question does not exist or is not available to you.");
  const replay = answered.get(body.operation_id);
  if (replay) return replayAnswer(replay, q, body);
  if (q.state !== "pending" || body.expected !== q.decision_revision) return refuse(409, "stale_revision", "The question changed before this answer was recorded.");
  if (invalidContent(q, body)) return refuse(422, "invalid_choice", "This answer does not match the question's choices.");
  const next = answeredQuestion(q, body);
  questions.set(q.decision_id, next); answered.set(body.operation_id, { decision: q.decision_id, answer: body.answer, option: body.option });
  return operation(body, next);
}

/** List, detail and `question.answer` over the fixtures; answers last for the mock session. */
export function questionHandlers({ choices = false, supervisor = false }: { choices?: boolean; supervisor?: boolean } = {}) {
  const rows = questionFixtures({ choices });
  if (supervisor) rows.unshift({ ...pending(6, FIXTURE_IDS.replay, "Fixture: should the next release keep the previous routing defaults?", 2),
    asked_by: "global_supervisor", task_id: null });
  const questions = new Map(rows.map(q => [q.decision_id, q] as const));
  const dismissed = new Set<string>();
  const answered = new Map<string, Answer>();
  return [
    http.get("/api/questions/decisions", ({ request }) => questionList(questions, request, dismissed)),
    ...(supervisor ? [http.post("/api/v1/attention/:id/dismiss", async ({ request, params }) => {
      const q = questions.get(fixtureQuestionId(6))!;
      const id = `supervisor_question:${q.decision_id}:${q.project_id}`;
      const body = await request.json() as { expected_revision: string };
      if (id !== params.id || body.expected_revision !== q.decision_revision || q.state !== "pending") {
        return refuse(409, "attention_revision_changed", "The question changed.");
      }
      dismissed.add(q.decision_id);
      return HttpResponse.json({ dismissed: true, attention_id: id, expected_revision: q.decision_revision, dismissed_at_ms: SERVER_TIME_MS });
    })] : []),
    http.get("/api/questions/decisions/:id", ({ params }) => {
      const q = questions.get(String(params.id));
      return q ? HttpResponse.json({ api_version: "question-inbox-1", server_time_ms: SERVER_TIME_MS, item: q }) : refuse(404, "not_found", "This question does not exist or is not available to you.");
    }),
    http.post("/api/v1/actions", ({ request }) => answerQuestion(request, questions, answered)),
  ];
}
