import { screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import bootstrap from "../../../contracts/proposed/bootstrap.json";
import proposed from "../../../contracts/proposed/question-options.json";
import openFixture from "../../../contracts/live/dashboard-read-g2/fixtures/question-inbox-open.json";
import confirmed from "../../../contracts/live/dashboard-actions/fixtures/operation-confirmed.json";
import { adaptQuestion, adaptQuestions } from "../../api/adapters/questions";
import { handlersFor } from "../../mocks/handlers";
import { decisionId, decisionPage } from "../../test/decisions";
import { renderApp } from "../../test/renderApp";
import { feedbackComment, feedbackDetail, feedbackEnvelope } from "../../test/resultsFeedback";
import { freezeQuestionAnswer, freezeQuestionChoice } from "./questionAnswer";

/**
 * Creator-defined decision choices (PROPOSED contracts/proposed/question-options.md): buttons on
 * Decisions and on the linked exact Results revision, one-click choice, retry/stale/concurrent
 * outcomes, the legacy free-text flow and the fallback when no result binding is available.
 */
const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" })); afterEach(() => server.resetHandlers()); afterAll(() => server.close());

const result = feedbackDetail();
const PROJECT = result.result.project_id;
const LINK = { result_id: result.result.id, revision: result.revision.revision };
const CHOICE = { ...proposed.open_linked.items[0]!, project_id: PROJECT, result: LINK };
const ID = CHOICE.decision_id;
const LEGACY = { ...openFixture.items[0]!, project_id: PROJECT, result: LINK, question: "Keep the legacy lease format?" };
const LABELS = ["Restore branch", "Publish on a new branch", "Drop change"];
const NOW = proposed.open_linked.server_time_ms;

const page = (items: unknown[]) => ({ api_version: "question-inbox-1", server_time_ms: NOW, next_cursor: null, items });
const detail = (item: unknown) => ({ api_version: "question-inbox-1", server_time_ms: NOW, item });
function answered(q: typeof CHOICE, option: string) {
  const label = q.options.find(o => o.option_id === option)!.label;
  return { ...q, decision_revision: "2", state: "answered", answer: label, answered_at_ms: NOW + 1000, delivery: { kind: "wait" }, selected_option_id: option };
}
const operation = (body: { operation_id: string }, id: string, disposition = "confirmed") => ({ ...confirmed, data: { ...confirmed.data, operation_id: body.operation_id, disposition,
  scope: { kind: "project", project_id: PROJECT }, subject_refs: [{ type: "decision", id, revision: "1" }],
  receipt_refs: disposition === "confirmed" ? [{ type: "decision_receipt", id, revision: "2" }] : [], affected_entities: [] } });

type Sent = { operation_id: string; kind: string; payload: Record<string, unknown> };
/** One fake AQ server over a set of questions: list (with the result filter), detail and `question.answer`. */
function serve(questions: Record<string, unknown>[], { link = true, answer }: { link?: boolean; answer?: (body: Sent) => Response | undefined } = {}) {
  const state = new Map(questions.map(q => [String(q.decision_id), q]));
  const sent: Sent[] = [], listUrls: URL[] = [];
  const caps = ["dashboard.actions", "questions.read", "questions.answer", ...(link ? ["questions.result_link"] : []), "results.read", "results.comment"];
  server.use(
    http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data, principal: { ...bootstrap.data.principal, id: decisionId(9) },
      capabilities: [...bootstrap.data.capabilities.filter(c => !caps.includes(c.name)), ...caps.map(name => ({ name, version: "1", enabled: true }))] } })),
    http.get("/api/reviews/decisions", () => HttpResponse.json({ ...decisionPage(), items: [] })),
    http.get("/api/questions/decisions", ({ request }) => {
      const url = new URL(request.url); listUrls.push(url);
      const open = url.searchParams.get("state") !== "closed", rid = url.searchParams.get("result_id");
      return HttpResponse.json(page([...state.values()].filter(q => (q.state === "pending") === open && (!rid || (q.result as typeof LINK | null)?.result_id === rid))));
    }),
    http.get("/api/questions/decisions/:id", ({ params }) => HttpResponse.json(detail(state.get(String(params.id))))),
    http.post("/api/v1/actions", async ({ request }) => {
      const body = await request.json() as Sent; sent.push(body);
      const id = (body as unknown as { subject: { id: string } }).subject.id;
      const override = answer?.(body);
      if (override) return override;
      const q = state.get(id)! as typeof CHOICE;
      state.set(id, body.payload.option_id ? answered(q, String(body.payload.option_id)) : { ...q, decision_revision: "2", state: "answered", answer: String(body.payload.answer), answered_at_ms: NOW + 1000, delivery: { kind: "wait" } });
      return HttpResponse.json(operation(body, id));
    }),
    http.get("/api/v1/results/:id/revisions/:revision", () => HttpResponse.json(feedbackEnvelope(result))),
    http.get("/api/v1/results/:id/revisions/:revision/comments", () => HttpResponse.json(feedbackEnvelope({ items: [feedbackComment()], next_cursor: null }, PROJECT))),
  );
  return { state, sent, listUrls, set: (id: string, q: unknown) => state.set(id, q as Record<string, unknown>) };
}

const RESULT_URL = `/results/${LINK.result_id}/revisions/${LINK.revision}`;
const choices = async () => within(await screen.findByRole("group", { name: "Choices" })).getAllByRole("button");

test("the proposed read adapts choices in order, the recorded choice and the result link; the choice request is strict", () => {
  const q = adaptQuestions(proposed.open_linked, true, undefined, { resultId: proposed.open_linked.items[0]!.result.result_id, revision: proposed.open_linked.items[0]!.result.revision }).items[0]!;
  expect(q.options).toEqual([{ id: "restore_branch", label: "Restore branch" }, { id: "publish_new_branch", label: "Publish on a new branch" }, { id: "drop_change", label: "Drop change" }]);
  expect(q.selectedOptionId).toBeNull();
  expect(adaptQuestion(proposed.answered_detail, ID).item).toMatchObject({ state: "answered", selectedOptionId: "publish_new_branch", answer: "Publish on a new branch" });
  // Legacy items (no new fields) still adapt as free-text questions.
  expect(adaptQuestions(openFixture, true).items[0]).toMatchObject({ options: null, selectedOptionId: null, result: null });

  const bad = (item: Record<string, unknown>) => () => adaptQuestions(page([{ ...proposed.open_linked.items[0], ...item }]), true);
  expect(bad({ options: [CHOICE.options[0]] })).toThrow();
  expect(bad({ options: [CHOICE.options[0], CHOICE.options[0]] })).toThrow();
  expect(bad({ options: [CHOICE.options[0], { option_id: "Bad id", label: "x" }] })).toThrow();
  // A workspace approval scope on an option is accepted; any other extra key is still refused.
  const scoped = { ...CHOICE.options[0], workspace_approval: { access: "read" } };
  expect(adaptQuestions(page([{ ...proposed.open_linked.items[0], options: [scoped, CHOICE.options[1]] }]), true).items[0]!.options![0]).toEqual({ id: CHOICE.options[0]!.option_id, label: CHOICE.options[0]!.label });
  expect(bad({ options: [{ ...CHOICE.options[0], secret: "x" }, CHOICE.options[1]] })).toThrow();
  expect(bad({ options: [{ ...CHOICE.options[0], workspace_approval: "all" }, CHOICE.options[1]] })).toThrow();
  expect(bad({ selected_option_id: "restore_branch" })).toThrow();
  expect(() => adaptQuestion(detail({ ...proposed.answered_detail.item, selected_option_id: "unknown" }), ID)).toThrow();
  expect(adaptQuestion(detail({ ...proposed.answered_detail.item, selected_option_id: null }), ID).item).toMatchObject({ state: "answered", selectedOptionId: null });
  expect(() => adaptQuestions(proposed.open_linked, true, undefined, { resultId: LINK.result_id, revision: "f".repeat(64) })).toThrow();

  const frozen = freezeQuestionChoice(q, "publish_new_branch");
  const body = JSON.parse(frozen.bytes);
  expect(Object.keys(body.payload).sort()).toEqual(Object.keys(proposed.choice_request.payload).sort());
  expect(body).toEqual({ ...proposed.choice_request, operation_id: frozen.id, payload: { ...proposed.choice_request.payload, operation_id: frozen.id } });
  expect(() => freezeQuestionChoice(q, "merge")).toThrow();
  expect(() => freezeQuestionAnswer(q, "free text")).toThrow();
});

test("Decisions: three labelled buttons in order; one click on the middle choice records its ID and shows the confirmed choice after a refresh", async () => {
  const fake = serve([CHOICE]);
  const view = renderApp(`/decisions/${ID}?kind=question`);
  const buttons = await choices();
  expect(buttons.map(b => b.textContent)).toEqual(LABELS);
  expect(screen.getByRole("group", { name: "Choices" })).toHaveAccessibleDescription(/One click records your choice for decision .* at revision 1/);
  expect(screen.queryByRole("textbox", { name: "Answer" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Publish on a new branch" }));
  expect(await screen.findByText("Publish on a new branch", { selector: "blockquote" })).toHaveAttribute("data-selected-option-id", "publish_new_branch");
  expect(screen.getByText(/Confirmed by AQ/)).toHaveTextContent("publish_new_branch");
  expect(fake.sent).toHaveLength(1);
  expect(fake.sent[0]).toMatchObject({ kind: "question.answer", payload: { expected_revision: "1", option_id: "publish_new_branch" } });
  expect(fake.sent[0]!.payload).not.toHaveProperty("answer");
  expect(screen.queryByRole("group", { name: "Choices" })).toBeNull();

  view.unmount(); // a fresh load reads the recorded choice from the server
  renderApp(`/decisions/${ID}?kind=question&state=closed`);
  expect(await screen.findByText("Publish on a new branch", { selector: "blockquote" })).toBeInTheDocument();
  expect(screen.getByText("Answered", { selector: "[class*=chip]" })).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "Choices" })).toBeNull();
  expect(screen.getByRole("link", { name: "Open the linked result revision" })).toHaveAttribute("href", `${RESULT_URL}?scope=project%3A${PROJECT}`);
});

test("an unknown outcome locks the other choices and retries the exact same bytes", async () => {
  let fail = true;
  const fake = serve([CHOICE], { answer: () => fail ? HttpResponse.json({}, { status: 503 }) : undefined });
  renderApp(`/decisions/${ID}?kind=question`);
  await userEvent.click((await choices())[1]!);
  await screen.findByText(/Delivery is unknown/);
  expect(screen.getByRole("button", { name: "Publish on a new branch" })).toHaveAttribute("aria-pressed", "true");
  for (const label of LABELS) expect(screen.getByRole("button", { name: label })).toBeDisabled();
  fail = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry same choice" }));
  await screen.findByText("Publish on a new branch", { selector: "blockquote" });
  expect(fake.sent).toHaveLength(2);
  expect(JSON.stringify(fake.sent[1])).toBe(JSON.stringify(fake.sent[0]));
});

test("a stale or concurrent answer is refused; a deliberate refresh shows the choice that was recorded", async () => {
  const fake = serve([CHOICE], { answer: () => {
    fake.set(ID, answered(CHOICE, "drop_change")); // another tab answered first
    return HttpResponse.json({ request_id: "x", code: "stale_revision", message: "stale", retryable: false }, { status: 409 });
  } });
  renderApp(`/decisions/${ID}?kind=question`);
  await userEvent.click((await choices())[1]!);
  await screen.findByText(/The question changed or was already answered/);
  for (const label of LABELS) expect(screen.getByRole("button", { name: label })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Refresh question" }));
  expect(await screen.findByText("Drop change", { selector: "blockquote" })).toHaveAttribute("data-selected-option-id", "drop_change");
  expect(screen.queryByRole("group", { name: "Choices" })).toBeNull();
  expect(fake.sent).toHaveLength(1);
});

test("a refused invalid choice can be sent again only after a refresh, as a new operation", async () => {
  const fake = serve([CHOICE], { answer: () => HttpResponse.json({ request_id: "x", code: "invalid_choice", message: "invalid", retryable: false }, { status: 422 }) });
  renderApp(`/decisions/${ID}?kind=question`);
  await userEvent.click((await choices())[2]!);
  await screen.findByText(/The server refused this answer/);
  await userEvent.click(screen.getByRole("button", { name: "Refresh question" }));
  await screen.findByText("Question refreshed. Review it, then choose again.");
  await userEvent.click(screen.getByRole("button", { name: "Restore branch" }));
  await waitFor(() => expect(fake.sent).toHaveLength(2));
  expect(fake.sent[1]!.operation_id).not.toBe(fake.sent[0]!.operation_id);
  expect(fake.sent.map(s => s.payload.option_id)).toEqual(["drop_change", "restore_branch"]);
});

test("Results: the linked revision shows the choice buttons beside comments; the middle choice records in one click", async () => {
  const fake = serve([CHOICE]);
  renderApp(RESULT_URL);
  const section = await screen.findByRole("region", { name: "Decision needed on this revision" });
  expect(within(section).getAllByRole("button").slice(0, 3).map(b => b.textContent)).toEqual(LABELS);
  expect(fake.listUrls[0]!.searchParams.get("result_id")).toBe(LINK.result_id);
  expect(fake.listUrls[0]!.searchParams.get("result_revision")).toBe(LINK.revision);
  expect(fake.listUrls[0]!.searchParams.get("project_id")).toBe(PROJECT);
  await userEvent.click(within(section).getByRole("button", { name: "Publish on a new branch" }));
  const done = await screen.findByRole("region", { name: "Decision recorded on this revision" });
  expect(within(done).getByText("Publish on a new branch", { selector: "blockquote" })).toHaveAttribute("data-selected-option-id", "publish_new_branch");
  expect(within(done).getByText(/Confirmed by AQ/)).toBeInTheDocument();
  expect(within(done).getByRole("link", { name: "Open in Decisions" })).toHaveAttribute("href", `/decisions/${ID}?state=closed&kind=question`);
  expect(fake.sent).toHaveLength(1);
  expect(fake.sent[0]!.payload).toMatchObject({ option_id: "publish_new_branch" });
  // Continued commenting opens inline on the same revision.
  await userEvent.click(await screen.findByRole("button", { name: "Comments 1" }));
  const discussion = screen.getByRole("region", { name: "Result comments" });
  expect(within(discussion).getByRole("textbox", { name: "Comment" })).toBeEnabled();
  expect(within(discussion).getByRole("button", { name: "Post comment" })).toBeInTheDocument();
});

test("Results: a linked legacy open question keeps the free-text answer", async () => {
  const fake = serve([LEGACY]);
  renderApp(RESULT_URL);
  const section = await screen.findByRole("region", { name: "Decision needed on this revision" });
  expect(within(section).queryByRole("group", { name: "Choices" })).toBeNull();
  await userEvent.type(within(section).getByRole("textbox", { name: "Answer" }), "Keep it for one release.");
  await userEvent.click(within(section).getByRole("button", { name: "Send answer" }));
  expect(await screen.findByText("Keep it for one release.", { selector: "blockquote" })).toBeInTheDocument();
  expect(fake.sent[0]!.payload).toMatchObject({ answer: "Keep it for one release." });
  expect(fake.sent[0]!.payload).not.toHaveProperty("option_id");
});

test("Results: without a result binding, or when the linked read fails, the fallback links to Decisions", async () => {
  const fake = serve([CHOICE], { link: false });
  const view = renderApp(RESULT_URL);
  expect(await screen.findByText(/does not link decisions to result revisions/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open Decisions" })).toHaveAttribute("href", "/decisions?state=open");
  expect(screen.queryByRole("group", { name: "Choices" })).toBeNull();
  expect(fake.listUrls).toHaveLength(0);
  view.unmount();

  serve([CHOICE]);
  server.use(http.get("/api/questions/decisions", () => HttpResponse.json({}, { status: 500 })));
  renderApp(RESULT_URL);
  expect(await screen.findByText(/could not be read/, {}, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open Decisions" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
});
