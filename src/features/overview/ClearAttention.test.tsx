import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import type { AttentionItem } from "../../api/wire/overview";
import { handlersFor, envelope } from "../../mocks/handlers";
import { overview } from "../../mocks/inspectionData";
import { renderApp } from "../../test/renderApp";

const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const fixture = overview(null);
function reminder(id: string): AttentionItem {
  return { ...fixture.attention[1]!, id: `question:${id}:project`, dismissible: true, title: id,
    reason: `Question ${id}`, subject: { type: "question", id, revision: "3" }, action: null };
}

async function serve(initial: AttentionItem[], enabled = true, conflict?: string) {
  const bootstrap = await (await fetch("/api/v1/bootstrap")).json() as { data: { capabilities: { name: string }[] } };
  const capabilities = bootstrap.data.capabilities.filter(c => c.name !== "attention.dismiss");
  let rows = initial;
  const sent: unknown[] = [];
  server.use(
    http.get("/api/v1/bootstrap", () => HttpResponse.json(envelope({ ...bootstrap.data,
      capabilities: [...capabilities, { name: "attention.dismiss", version: "1", enabled }] }))),
    http.get("/api/v1/overview", () => HttpResponse.json(envelope({ ...fixture, attention: rows,
      counts: { ...fixture.counts, needs_you: { value: rows.length, accuracy: "exact" } } }))),
    http.post("/api/v1/attention/:id/dismiss", async ({ request, params }) => {
      sent.push([params.id, await request.json(), request.headers.get("x-aq-request")]);
      if (params.id === conflict) return HttpResponse.json({ code: "attention_revision_changed" }, { status: 409 });
      rows = rows.filter(row => row.id !== params.id);
      return HttpResponse.json({ dismissed: true, attention_id: params.id, expected_revision: "3" });
    }),
  );
  renderApp("/overview");
  return { sent, append: (item: AttentionItem) => rows.push(item), panel: await screen.findByRole("region", { name: "Needs your attention" }) };
}

test("clearing a question refreshes the count and the last clear hides the panel", async () => {
  const { panel, sent } = await serve([reminder("one"), reminder("two")]);
  expect(within(panel).getByRole("button", { name: "Clear all (2)" })).toBeVisible();
  expect(within(panel).getByRole("link", { name: "Answer: one" })).toHaveAttribute("href", "/decisions/one?kind=question");
  await userEvent.click(within(panel).getByRole("button", { name: "Clear reminder for Question one" }));
  await waitFor(() => expect(within(panel).queryByText("one")).toBeNull());
  expect(screen.getByTestId("overview-summary")).toHaveTextContent("1 item needs you.");
  expect(sent).toEqual([["question:one:project", { expected_revision: "3" }, "1"]]);
  await userEvent.click(within(panel).getByRole("button", { name: "Clear reminder for Question two" }));
  await waitFor(() => expect(panel).not.toBeInTheDocument());
  expect(screen.getByTestId("overview-summary")).toHaveTextContent("No items need you.");
});

test("bulk clearing skips protected and unversioned rows and refreshes after a conflict", async () => {
  const changed = reminder("changed");
  const protectedRow = { ...reminder("protected"), dismissible: false };
  const unversioned = { ...reminder("unknown"), subject: { type: "question", id: "unknown" } };
  const { panel, sent } = await serve([changed, { ...fixture.attention[0]!, action: null }, protectedRow, unversioned, reminder("two")], true, changed.id);
  await userEvent.click(within(panel).getByRole("button", { name: "Clear 2 reminders" }));
  expect(await within(panel).findByRole("alert")).toHaveTextContent(/couldn’t confirm/);
  expect(sent).toEqual([changed.id, reminder("two").id].map(id => [id, { expected_revision: "3" }, "1"]));
  expect(within(panel).getAllByRole("listitem")).toHaveLength(4);
  expect(within(panel).getByText("changed")).toBeVisible();
});

test("a principal lacking attention.dismiss cannot clear even a marked row", async () => {
  const { panel } = await serve([reminder("one"), reminder("two")], false);
  expect(within(panel).queryByRole("button", { name: /clear/i })).toBeNull();
});

test("clear all targets only the displayed revisions, even when a new question arrives", async () => {
  const { panel, sent, append } = await serve([reminder("one"), reminder("two")]);
  append(reminder("new"));
  await userEvent.click(within(panel).getByRole("button", { name: "Clear all (2)" }));
  expect(await within(panel).findByText("new")).toBeVisible();
  expect(within(panel).getAllByRole("listitem")).toHaveLength(1);
  expect(sent).toEqual(["one", "two"].map(id => [reminder(id).id, { expected_revision: "3" }, "1"]));
});
