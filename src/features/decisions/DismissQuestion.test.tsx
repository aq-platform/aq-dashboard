import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import bootstrap from "../../../contracts/proposed/bootstrap.json";
import openFixture from "../../../contracts/live/dashboard-read-g2/fixtures/question-inbox-open.json";
import { adaptQuestion } from "../../api/adapters/questions";
import { overview } from "../../mocks/inspectionData";
import { envelope, handlersFor } from "../../mocks/handlers";
import { decisionId, decisionPage } from "../../test/decisions";
import { renderApp } from "../../test/renderApp";

const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const item = { ...openFixture.items[0]!, decision_revision: "7", task_id: null, asked_by: "global_supervisor" };
const root = "/api/questions/decisions";
const detail = { api_version: "question-inbox-1", server_time_ms: openFixture.server_time_ms, item };
const path = `/decisions/${item.decision_id}?kind=question`;
const attention = `supervisor_question:${item.decision_id}:${item.project_id}`;
const dismiss = { name: "Dismiss for me" };

function setup(enabled = true) {
  const available = ["questions.read", "questions.answer", "dashboard.actions", "questions.dismiss"];
  const capabilities = bootstrap.data.capabilities.filter(c => !available.includes(c.name));
  const reads: URLSearchParams[] = [];
  server.use(
    http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data, principal: { ...bootstrap.data.principal, id: decisionId(9) },
      capabilities: [...capabilities, ...available.map(name => ({ name, version: "1", enabled: name !== "questions.dismiss" || enabled }))] } })),
    http.get("/api/reviews/decisions", () => HttpResponse.json({ ...decisionPage(), items: [] })),
    http.get(root, ({ request }) => {
      const params = new URL(request.url).searchParams;
      reads.push(params);
      const hidden = params.get("dismissed_only") === "true";
      const more = hidden && !params.get("cursor");
      const row = more ? { ...item, decision_id: decisionId(42) } : item;
      return HttpResponse.json({ ...openFixture, items: [row], next_cursor: more ? "next-page" : null });
    }),
    http.get(`${root}/${item.decision_id}`, () => HttpResponse.json(detail)),
  );
  return reads;
}

test("only pending supervisor questions without checkpoint or result links are eligible, including expired ones", () => {
  const eligible = (change: object) => adaptQuestion({ ...detail, item: { ...item, ...change } }, item.decision_id).item.dismissible;
  expect(eligible({})).toBe(true);
  expect(eligible({ asked_by: "project_supervisor", task_id: decisionId(4), expires_at_ms: detail.server_time_ms - 1 })).toBe(true);
  expect(eligible({ task_id: decisionId(4), asked_by: null })).toBe(false);
  expect(eligible({ task_id: decisionId(4), asked_by: "unknown" })).toBe(false);
  expect(eligible({ checkpoint: {} })).toBe(false);
  expect(eligible({ result: { result_id: decisionId(4), revision: "a".repeat(64) } })).toBe(false);
  expect(eligible({ state: "answered", answer: "Done", answered_at_ms: detail.server_time_ms, delivery: { kind: "wait" } })).toBe(false);
});

test("a legacy server gets the ordinary open read and no dismissal controls", async () => {
  const reads = setup(false);
  renderApp(path + "&state=dismissed");
  await screen.findByRole("textbox", { name: "Answer" });
  await waitFor(() => expect(reads.length).toBeGreaterThan(0));
  expect(reads.every(params => params.get("state") === "open" && !params.has("dismissed_only"))).toBe(true);
  expect(screen.queryByRole("button", dismiss)).toBeNull();
  expect(screen.queryByRole("button", { name: /^Dismissed/ })).toBeNull();
});

test("dismissed questions paginate in their own project and cache, preserving the selected question", async () => {
  const reads = setup();
  renderApp(path + `&scope=project:${item.project_id}&state=dismissed`);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: /Load more dismissed/ }));
  await screen.findByText("Dismissed for you. No answer was sent.");
  expect(screen.queryByRole("button", dismiss)).toBeNull();
  expect(reads.map(q => q.get("cursor"))).toEqual([null, "next-page"]);
  expect(reads.every(q => q.get("project_id") === item.project_id && q.get("state") === "open" && q.get("dismissed_only") === "true")).toBe(true);
  await user.click(screen.getByRole("button", { name: "Open" }));
  await waitFor(() => expect(reads.at(-1)?.has("dismissed_only")).toBe(false));
});

test.each(["conflict", "mismatched receipt"])("a %s keeps the draft and never claims success or retries", async outcome => {
  setup();
  const sent: unknown[] = [];
  server.use(http.post("/api/v1/attention/:id/dismiss", async ({ request }) => {
    sent.push([new URL(request.url).pathname, await request.json(), request.headers.get("x-aq-request")]);
    return outcome === "conflict" ? HttpResponse.json({ code: "attention_revision_changed" }, { status: 409 })
      : HttpResponse.json({ dismissed: true, attention_id: attention, expected_revision: "8" });
  }));
  renderApp(path);
  const user = userEvent.setup();
  const draft = await screen.findByRole("textbox", { name: "Answer" });
  await user.type(draft, "Keep this");
  await user.click(screen.getByRole("button", dismiss));
  expect(await screen.findByText(/question changed or still needs|different receipt/)).toBeVisible();
  expect(draft).toHaveValue("Keep this");
  await user.click(screen.getByRole("button", { name: "Refresh question" }));
  expect(await screen.findByRole("button", dismiss)).toBeEnabled();
  expect(sent).toEqual([[`/api/v1/attention/${encodeURIComponent(attention)}/dismiss`, { expected_revision: "7" }, "1"]]);
});

test("only a confirmed dismissal refreshes Open and Overview and never submits a draft", async () => {
  setup();
  let answerCalls = 0, overviewReads = 0;
  let confirmed = false;
  let release!: () => void;
  const receipt = new Promise<void>(resolve => { release = resolve; });
  server.use(
    http.get("/api/v1/overview", () => {
      overviewReads++;
      return HttpResponse.json(envelope(overview(null)));
    }),
    http.get(root, () => HttpResponse.json({ ...openFixture, items: confirmed ? [] : [item], next_cursor: null })),
    http.post("/api/v1/actions", () => { answerCalls++; return HttpResponse.error(); }),
    http.post("/api/v1/attention/:id/dismiss", async () => {
      await receipt;
      confirmed = true;
      return HttpResponse.json({ dismissed: true, attention_id: attention, expected_revision: "7", dismissed_at_ms: detail.server_time_ms });
    }),
  );
  renderApp(path);
  const user = userEvent.setup();
  const draft = await screen.findByRole("textbox", { name: "Answer" });
  await user.type(draft, "Keep this");
  await user.click(screen.getByRole("button", dismiss));
  expect(screen.getByRole("button", { name: "Dismissing…" })).toBeDisabled();
  expect(screen.getByRole("list", { name: "Agent questions" })).toBeVisible();
  const before = overviewReads;
  release();
  await screen.findByText("Dismissed for you. No answer was sent.");
  await waitFor(() => expect(overviewReads).toBeGreaterThan(before));
  await waitFor(() => expect(screen.queryByRole("list", { name: "Agent questions" })).toBeNull());
  expect(draft).toHaveValue("Keep this");
  expect(answerCalls).toBe(0);
});
