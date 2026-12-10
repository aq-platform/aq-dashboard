import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import openFixture from "../../../contracts/live/dashboard-read-g2/fixtures/question-inbox-open.json";
import confirmed from "../../../contracts/live/dashboard-actions/fixtures/operation-confirmed.json";
import proposed from "../../../contracts/proposed/question-options.json";
import { adaptQuestion } from "../../api/adapters/questions";
import { handlersFor, envelope } from "../../mocks/handlers";
import { overview } from "../../mocks/inspectionData";
import { decisionPage } from "../../test/decisions";
import { renderApp } from "../../test/renderApp";
import { AttentionChoices } from "./AttentionQuestion";

/**
 * Needs your attention answers open owner questions in place: the question (read through the
 * existing `question-inbox-1` read), its choices or a free-text answer, sent through the existing
 * `question.answer` action at the question's current revision.
 */
const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

type Row = ReturnType<typeof overview>["attention"][number];
const base = overview(null).attention;
const NOW = proposed.open_linked.server_time_ms;
const CHOICE = { ...proposed.open_linked.items[0]!, result: null };
const FREE = openFixture.items[0]!;
const LABELS = ["Restore branch", "Publish on a new branch", "Drop change"];

/** An attention item of kind `question` whose subject is the open question's decision. */
const questionRow = (q: { decision_id: string; decision_revision: string }, title: string): Row =>
  ({ ...base[1]!, id: `att-${q.decision_id}`, title, subject: { type: "decision", id: q.decision_id, revision: q.decision_revision }, action: null });
const failedRow: Row = { ...base[2]!, id: "att-failed", title: "Internal work failed", subject: { type: "task", id: "00000000-0000-0000-0000-000000000301", revision: "4" } };

type Sent = { operation_id: string; kind: string; subject: { id: string }; payload: Record<string, unknown> };
const operation = (body: Sent, project: string) => ({ ...confirmed, data: { ...confirmed.data, operation_id: body.operation_id, disposition: "confirmed",
  scope: { kind: "project", project_id: project }, subject_refs: [{ type: "decision", id: body.subject.id, revision: String(body.payload.expected_revision) }],
  receipt_refs: [{ type: "decision_receipt", id: body.subject.id, revision: "2" }], affected_entities: [] } });

/** A stateful server: overview attention, question detail and `question.answer`; an answered question leaves attention. */
async function serve(initial: Row[], questions: Record<string, unknown>[], answer?: (body: Sent) => Response | undefined) {
  let rows = initial;
  const state = new Map(questions.map(q => [String(q.decision_id), q]));
  const sent: Sent[] = [];
  const current = await (await fetch("/api/v1/bootstrap")).json() as { data: { capabilities: { name: string }[] } };
  const caps = ["dashboard.actions", "questions.read", "questions.answer"];
  server.use(
    http.get("/api/v1/bootstrap", () => HttpResponse.json(envelope({ ...current.data,
      capabilities: [...current.data.capabilities.filter(c => !caps.includes(c.name)), ...caps.map(name => ({ name, version: "1", enabled: true }))] }))),
    http.get("/api/v1/overview", () => HttpResponse.json(envelope({ ...overview(null), attention: rows, sources: [],
      counts: { ...overview(null).counts, needs_you: { value: rows.length, accuracy: "exact" as const } } }))),
    http.get("/api/reviews/decisions", () => HttpResponse.json({ ...decisionPage(), items: [] })),
    http.get("/api/questions/decisions/:id", ({ params }) => HttpResponse.json({ api_version: "question-inbox-1", server_time_ms: NOW, item: state.get(String(params.id)) })),
    http.post("/api/v1/actions", async ({ request }) => {
      const body = await request.json() as Sent; sent.push(body);
      const override = answer?.(body);
      if (override) return override;
      const q = state.get(body.subject.id)!;
      state.set(body.subject.id, { ...q, decision_revision: "2", state: "answered", answer: String(body.payload.answer ?? body.payload.option_id), answered_at_ms: NOW + 1, delivery: { kind: "wait" },
        ...(body.payload.option_id ? { answer: LABELS[0], selected_option_id: body.payload.option_id } : {}) });
      rows = rows.filter(row => row.subject.id !== body.subject.id);
      return HttpResponse.json(operation(body, String(q.project_id)));
    }),
  );
  return { sent, set: (id: string, q: Record<string, unknown>) => state.set(id, q) };
}

const region = () => screen.findByRole("region", { name: "Needs your attention" });
const needsYouCount = () => screen.getByRole("list", { name: "Work counts" }).querySelector("[data-count=needs_you]")!;

test("a question with choices shows its text, project, task and one button per choice, and no Dismiss", async () => {
  await serve([questionRow(CHOICE, "Deliver the diverged change")], [CHOICE]);
  renderApp("/overview");
  const panel = await region();
  expect(await within(panel).findByText(CHOICE.question)).toBeInTheDocument();
  // The row's project is another project, so the question's own project id is shown; the task title comes from the question read.
  expect(within(panel).getByText(/Marketplace CP3/)).toHaveTextContent(/^Project \S+ · Marketplace CP3$/);
  const group = within(panel).getByRole("group", { name: "Choices" });
  expect(within(group).getAllByRole("button").map(b => b.textContent)).toEqual(LABELS);
  expect(within(panel).queryByRole("textbox")).toBeNull();
  expect(within(panel).queryByRole("button", { name: /dismiss/i })).toBeNull();
  expect(within(panel).queryByText(/Recommended/)).toBeNull();
});

test("the recommended choice is marked", () => {
  const { item: q } = adaptQuestion({ api_version: "question-inbox-1", server_time_ms: NOW, item: CHOICE }, CHOICE.decision_id);
  const flow = { status: "", outcome: null, busy: false, chosen: null, setChosen: () => {}, locked: false, send: async () => {} };
  render(<AttentionChoices question={q} recommendedOptionId="publish_new_branch" flow={flow} />);
  const marked = screen.getByRole("button", { name: /^Publish on a new branch\s*\(Recommended\)$/ });
  expect(marked).toHaveAttribute("data-recommended", "true");
  expect(screen.getByRole("button", { name: "Restore branch" })).not.toHaveAttribute("data-recommended");
});

test("a free-text question shows an Other answer field instead of choices", async () => {
  await serve([questionRow(FREE, "Pick the migration database")], [FREE]);
  renderApp("/overview");
  const panel = await region();
  expect(await within(panel).findByText(FREE.question)).toBeInTheDocument();
  expect(within(panel).getByText(/Task 00000000/)).toBeInTheDocument();
  expect(within(panel).queryByRole("group", { name: "Choices" })).toBeNull();
  expect(within(panel).getByRole("textbox", { name: "Other" })).toBeInTheDocument();
});

test("choosing sends question.answer at the current revision; on success the item leaves and the count drops", async () => {
  const fake = await serve([questionRow(CHOICE, "Deliver the diverged change"), failedRow], [CHOICE]);
  renderApp("/overview");
  const panel = await region();
  await waitFor(() => expect(needsYouCount()).toHaveTextContent(/^2\s*need you/));
  await userEvent.click(await within(panel).findByRole("button", { name: "Publish on a new branch" }));
  await waitFor(() => expect(screen.queryByText(CHOICE.question)).not.toBeInTheDocument());
  expect(screen.queryByText("Deliver the diverged change")).not.toBeInTheDocument();
  await waitFor(() => expect(needsYouCount()).toHaveTextContent(/^1\s*need you/));
  expect(fake.sent).toHaveLength(1);
  expect(fake.sent[0]).toMatchObject({ kind: "question.answer", subject: { id: CHOICE.decision_id }, payload: { expected_revision: "1", option_id: "publish_new_branch" } });
});

test("submitting Other text answers a free-text question and removes the item", async () => {
  const fake = await serve([questionRow(FREE, "Pick the migration database")], [FREE]);
  renderApp("/overview");
  const panel = await region();
  await userEvent.type(await within(panel).findByRole("textbox", { name: "Other" }), "Postgres 17");
  await userEvent.click(within(panel).getByRole("button", { name: "Send answer" }));
  await waitFor(() => expect(screen.queryByText(FREE.question)).not.toBeInTheDocument());
  expect(fake.sent[0]).toMatchObject({ kind: "question.answer", payload: { expected_revision: "1", answer: "Postgres 17" } });
});

test("a stale revision is refused: the item stays and the reason is shown", async () => {
  const fake = await serve([questionRow(CHOICE, "Deliver the diverged change")], [CHOICE], () => {
    fake.set(CHOICE.decision_id, { ...CHOICE, decision_revision: "2", state: "answered", answer: "Drop change", answered_at_ms: NOW + 1, delivery: { kind: "wait" }, selected_option_id: "drop_change" });
    return HttpResponse.json({ request_id: "x", code: "stale_revision", message: "stale", retryable: false }, { status: 409 });
  });
  renderApp("/overview");
  const panel = await region();
  await userEvent.click(await within(panel).findByRole("button", { name: "Restore branch" }));
  expect(await within(panel).findByRole("alert")).toHaveTextContent(/The question changed or was already answered/);
  expect(within(panel).getByText("Deliver the diverged change")).toBeInTheDocument();
  expect(await within(panel).findByText("This question was already answered.")).toBeInTheDocument();
  expect(needsYouCount()).toHaveTextContent(/^1\s*need you/);
});

test("a failed request keeps the item, says the outcome is unknown and retries the exact same bytes", async () => {
  let fail = true;
  const fake = await serve([questionRow(CHOICE, "Deliver the diverged change")], [CHOICE], () => fail ? HttpResponse.json({}, { status: 503 }) : undefined);
  renderApp("/overview");
  const panel = await region();
  await userEvent.click(await within(panel).findByRole("button", { name: "Drop change" }));
  expect(await within(panel).findByRole("alert")).toHaveTextContent(/Delivery is unknown/);
  expect(within(panel).getByText(CHOICE.question)).toBeInTheDocument();
  for (const label of LABELS) expect(within(panel).getByRole("button", { name: label })).toBeDisabled();
  fail = false;
  await userEvent.click(within(panel).getByRole("button", { name: "Retry same answer" }));
  await waitFor(() => expect(screen.queryByText(CHOICE.question)).not.toBeInTheDocument());
  expect(fake.sent).toHaveLength(2);
  expect(JSON.stringify(fake.sent[1])).toBe(JSON.stringify(fake.sent[0]));
});

test("items of kinds an older server still sends render generically, without Dismiss, and an unknown kind does not crash", async () => {
  const unknown = { ...failedRow, id: "att-new", kind: "something_new", title: "A newer kind of item" } as unknown as Row;
  const internal = { ...failedRow, id: "att-int", kind: "internal_work", title: "Internal work failed twice" } as unknown as Row;
  await serve([failedRow, internal, unknown, { ...base[0]! }], []);
  renderApp("/overview");
  const panel = await region();
  const rows = await within(panel).findAllByRole("listitem");
  expect(rows).toHaveLength(4);
  expect(within(panel).getByText("Internal work failed")).toBeInTheDocument();
  expect(within(panel).getByText("A newer kind of item")).toBeInTheDocument();
  expect(within(panel).getByText("Unsupported item type")).toBeInTheDocument();
  expect(within(panel).queryByRole("button", { name: /dismiss/i })).toBeNull();
  expect(within(panel).queryByRole("group", { name: "Choices" })).toBeNull();
});
