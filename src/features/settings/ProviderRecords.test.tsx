import { screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { handlersFor } from "../../mocks/handlers";
import { swarmEnvelope } from "../../mocks/swarm";
import { renderApp } from "../../test/renderApp";
import type { AddProviderRecord, ProviderRecord } from "../../api/providerRecords";
vi.mock("../../api/providerRecords", async importOriginal => ({ ...await importOriginal<typeof import("../../api/providerRecords")>(), provider_records: true }));
const node = "00000000-0000-4000-8000-000000000001";
const initial: ProviderRecord = { record_id: "00000000-0000-4000-8000-000000000002", sequence: 1, enabled: true, provider: "google", credential_kind: "antigravity_oauth_token", account_reference: "Team", endpoint_reference: "default", machines: [node], has_source_file: false, local_endpoints: [], harnesses: ["antigravity"] };
const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" })); afterEach(() => server.resetHandlers()); afterAll(() => server.close());
function fixture() {
  let records = [initial]; const adds: AddProviderRecord[] = []; const removes: unknown[] = [];
  server.use(http.get("/api/provider-records", () => HttpResponse.json({ records })), http.get("/api/v1/swarm", () => HttpResponse.json(swarmEnvelope({ machines: [{ id: "desktop", label: "Desktop", nodes: [{ node: { id: node }, name: "Worker" }], cli_fetch_progress: [{ cli: "antigravity", version: "1", state: "pending", phase: "awaiting_report", fresh: false, updated_at: "2026-12-23T12:00:00Z" }] }] }))),
    http.post("/api/provider-records", async ({ request }) => { const body = await request.json() as AddProviderRecord; adds.push(body); const r = { ...initial, ...body, record_id: node }; records = [...records, r]; return HttpResponse.json(r); }),
    http.post("/api/provider-records/remove", async ({ request }) => { const body = await request.json() as { record_id: string }; removes.push(body); records = records.map(r => r.record_id === body.record_id ? { ...r, enabled: false } : r); return HttpResponse.json({ ...body, provider: "google", enabled: false }); }));
  return { adds, removes };
}
async function open() { renderApp("/settings?tab=providers"); return screen.findByRole("table", { name: "Provider records" }); }
test("records show reported CLI phases and unknown sign-in, removal stages until shared Save", async () => {
  const { removes } = fixture(); const table = await open();
  expect(within(table).getByText("Sign-in unverified")).toBeVisible();
  expect(await within(table).findByText(/Pending · awaiting report/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Remove Google Team" })); expect(removes).toHaveLength(0);
  await userEvent.click(screen.getByRole("tab", { name: "Display" }));
  await userEvent.click(screen.getAllByRole("link", { name: "Overview" })[0]!);
  const warning = await screen.findByRole("alertdialog"); await userEvent.click(within(warning).getByRole("button", { name: "Stay in Settings" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(removes).toHaveLength(1));
  await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled());
});
test("subscription add sends only record metadata and machine UUID scope, with CLI import guidance", async () => {
  const { adds } = fixture(); await open(); await userEvent.click(screen.getByRole("button", { name: "Add provider" }));
  await userEvent.selectOptions(screen.getByLabelText("Provider", { selector: "select" }), "3");
  await userEvent.type(screen.getByLabelText("Account reference"), "Second");
  await userEvent.click(screen.getByLabelText("All machines"));
  await userEvent.click(await screen.findByLabelText("Desktop · Worker"));
  expect(screen.getAllByText("aq provider login import google --file …").length).toBeGreaterThan(0);
  expect(document.querySelector('input[type="file"], textarea')).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Stage provider" })); expect(adds).toHaveLength(0);
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByRole("link", { name: "Add its models in Intelligence" });
  expect(adds[0]).toEqual({ operation_id: expect.any(String), provider: "google", credential_kind: "antigravity_oauth_token", account_reference: "Second", endpoint_reference: "default", machines: [node], local_endpoints: [] });
});
test("local endpoints require a machine and send per-machine host and port", async () => {
  const { adds } = fixture(); await open(); await userEvent.click(screen.getByRole("button", { name: "Add provider" }));
  await userEvent.selectOptions(screen.getByLabelText("Provider", { selector: "select" }), "4"); await userEvent.type(screen.getByLabelText("Account reference"), "Local");
  await userEvent.click(screen.getByRole("button", { name: "Stage provider" })); expect(await screen.findByRole("alert")).toHaveTextContent("Choose at least one machine");
  await userEvent.click(await screen.findByLabelText("Desktop · Worker"));
  await userEvent.click(screen.getByRole("button", { name: "Stage provider" })); await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(adds).toHaveLength(1)); expect(adds[0]?.local_endpoints).toEqual([{ machine: node, host: "localhost", port: 11434 }]);
});
test("uncertain saves lock edits and retry the identical operation", async () => {
  fixture(); const posts: unknown[] = [];
  server.use(http.post("/api/provider-records/remove", async ({ request }) => { const body = await request.json(); posts.push(body); return posts.length === 1 ? HttpResponse.error() : HttpResponse.json({ ...(body as object), enabled: false }); }));
  await open(); await userEvent.click(screen.getByRole("button", { name: "Remove Google Team" })); await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByText(/Provider change is unconfirmed/); expect(screen.getByRole("button", { name: "Add provider" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Retry same provider operation" })); await waitFor(() => expect(posts).toHaveLength(2)); expect(posts[1]).toEqual(posts[0]);
});
test("feature-disabled route is a concise fallback without legacy mutation", async () => {
  fixture(); server.use(http.get("/api/provider-records", () => new HttpResponse(null, { status: 404 })));
  renderApp("/settings?tab=providers"); expect(await screen.findByText("Provider records are unavailable on this server.")).toBeVisible(); expect(screen.getByRole("button", { name: "Add provider" })).toBeDisabled();
});
test("a refusal preserves only the unsaved portion of a multi-record save", async () => {
  fixture(); let records = [initial, { ...initial, record_id: node, account_reference: "Other" }];
  const posts: { operation_id: string; record_id: string }[] = [];
  server.use(http.get("/api/provider-records", () => HttpResponse.json({ records })), http.post("/api/provider-records/remove", async ({ request }) => {
    const body = await request.json() as { operation_id: string; record_id: string }; posts.push(body);
    if (posts.length === 2) return HttpResponse.json({ error: "conflict", message: "Provider changed; retry after review." }, { status: 409 });
    records = records.map(r => r.record_id === body.record_id ? { ...r, enabled: false } : r);
    return HttpResponse.json({ ...body, enabled: false });
  }));
  await open(); await userEvent.click(screen.getByRole("button", { name: "Remove Google Team" })); await userEvent.click(screen.getByRole("button", { name: "Remove Google Other" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Provider changed"); expect(posts).toHaveLength(2);
  expect(screen.getAllByText("Removal pending")).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(posts).toHaveLength(3)); expect(posts[2]).toEqual(posts[1]);
  await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled());
});
