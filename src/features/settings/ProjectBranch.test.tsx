import { webcrypto } from "node:crypto";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { vi } from "vitest";
import bootstrap from "../../../contracts/proposed/bootstrap.json";
import { handlersFor } from "../../mocks/handlers";
import { projectRecord } from "../../test/projectBindings";
import { renderApp } from "../../test/renderApp";
import type { BranchRequest } from "./projectBranch";

const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => { sessionStorage.clear(); vi.stubGlobal("crypto", webcrypto); });
afterEach(() => { server.resetHandlers(); vi.unstubAllGlobals(); });
afterAll(() => server.close());
function fixture(publication = true) {
  const base = projectRecord();
  const record = { ...base, binding: { ...base.binding, publication: publication ? { target: "refs/heads/main" } : null, paused: null } };
  let reads = 0;
  server.use(
    http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data, capabilities: [...bootstrap.data.capabilities.filter(c => c.name !== "projects.read"), { name: "projects.read", version: "1", enabled: true }] } })),
    http.get("/api/projects", () => { reads++; return HttpResponse.json({ items: [record], next_cursor: null }); }),
  );
  return { record, id: record.binding.project_id, reads: () => reads };
}
async function open() {
  await userEvent.click(await screen.findByRole("button", { name: "Change branch" }));
  const dialog = screen.getByRole("dialog", { name: "Change branch for Project 1?" });
  await userEvent.clear(within(dialog).getByLabelText("New branch"));
  await userEvent.type(within(dialog).getByLabelText("New branch"), "release/next");
  return dialog;
}
function receipt(id: string, body: BranchRequest, disposition = "changed") {
  return { ...body, project_id: id, revision: 3, repository_binding_generation: 4, target: `refs/heads/${body.branch}`, disposition };
}
test("shows current branch and confirmation warning; success refreshes branch and binding", async () => {
  const f = fixture();
  server.use(http.post(`/api/projects/${f.id}/branch`, async ({ request }) => {
    const body = await request.json() as BranchRequest;
    expect(Object.keys(body).sort()).toEqual(["branch", "expected_revision", "operation_id"]);
    expect(body.expected_revision).toBe(2);
    expect(body.operation_id).toMatch(/^[\da-f-]{36}$/);
    f.record.binding.publication!.target = "refs/heads/release/next";
    f.record.revision = 3;
    return HttpResponse.json(receipt(f.id, body));
  }));
  renderApp("/settings?tab=projects");
  const dialog = await open();
  expect(screen.getByText("main")).toBeVisible();
  expect(within(dialog).getByText(/In-flight or held work/)).toBeVisible();
  await userEvent.click(within(dialog).getByRole("button", { name: "Confirm branch change" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await screen.findByText("release/next")).toBeVisible();
  expect(f.reads()).toBeGreaterThan(1);
});
test("unconfigured binding has an explicit empty branch; cancel sends nothing", async () => {
  const f = fixture(false); let calls = 0;
  server.use(http.post(`/api/projects/${f.id}/branch`, () => { calls++; return HttpResponse.json({}); }));
  renderApp("/settings?tab=projects");
  const dialog = await open();
  expect(screen.getByText("Not configured")).toBeVisible();
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(calls).toBe(0);
});
test("all typed blockers show readable reasons, counts, IDs and pause guidance", async () => {
  const f = fixture();
  server.use(http.post(`/api/projects/${f.id}/branch`, () => HttpResponse.json({ error: "project_branch_change_blocked", message: "Branch change blocked", blockers: [
    { code: "project_not_paused" }, { code: "live_attempts", count: 2, ids: ["attempt-one", "attempt-two"] }, { code: "pending_deliveries", count: 1, ids: ["delivery-one"] },
  ] }, { status: 409 })));
  renderApp("/settings?tab=projects"); const dialog = await open();
  await userEvent.click(within(dialog).getByRole("button", { name: "Confirm branch change" }));
  const alert = await within(dialog).findByRole("alert");
  expect(alert).toHaveTextContent("The project is not paused");
  expect(alert).toHaveTextContent("Running or offered attempts");
  expect(alert).toHaveTextContent("(2): attempt-one, attempt-two");
  expect(alert).toHaveTextContent("Results are awaiting delivery");
  expect(alert).toHaveTextContent("delivery-one");
});
test.each([
  [400, { error: "invalid_branch", message: "Enter a plain Git branch name." }, "Enter a plain Git branch name."],
  [403, { error: "forbidden" }, "Only the owner"],
  [409, { error: "publication_missing", message: "No publication or onboarded binding is configured." }, "No publication or onboarded binding"],
  [409, { error: "new_server_refusal" }, "new server refusal"],
  [409, { error: "conflict", message: "Binding revision changed. Refresh and try again." }, "Binding revision changed"],
  [409, { error: "conflict", message: "aq-git unavailable" }, "aq-git unavailable"],
  [409, { error: "conflict", message: "Repository generation drift" }, "Repository generation drift"],
])("HTTP %s refusal remains readable", async (status, body, text) => {
  const f = fixture(); server.use(http.post(`/api/projects/${f.id}/branch`, () => HttpResponse.json(body, { status })));
  renderApp("/settings?tab=projects"); const dialog = await open();
  await userEvent.click(within(dialog).getByRole("button", { name: "Confirm branch change" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(text);
});
test("branch-not-found receipt explains new submission and refreshes generation", async () => {
  const f = fixture(); const requests: BranchRequest[] = [];
  server.use(http.post(`/api/projects/${f.id}/branch`, async ({ request }) => {
    const body = await request.json() as BranchRequest; requests.push(body);
    f.record.revision = 3;
    return HttpResponse.json({ ...receipt(f.id, body, "refused"), branch: "main", target: "refs/heads/main", refusal: { code: "branch_not_found", requested_branch: body.branch, message: "Push the branch first" } }, { status: 409 });
  }));
  renderApp("/settings?tab=projects"); const dialog = await open();
  await userEvent.click(within(dialog).getByRole("button", { name: "Confirm branch change" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Push it, then submit a new change");
  await waitFor(() => expect(f.reads()).toBeGreaterThan(1));
  await userEvent.click(within(dialog).getByRole("button", { name: "Confirm branch change" }));
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(requests[1]!.operation_id).not.toBe(requests[0]!.operation_id);
  expect(requests[1]!.expected_revision).toBe(3);
});
test.each(["transport", "server", "malformed"])("retry after %s uncertainty keeps the complete request even after closing", async failure => {
  const f = fixture(); const requests: BranchRequest[] = [];
  server.use(http.post(`/api/projects/${f.id}/branch`, async ({ request }) => {
    const body = await request.json() as BranchRequest; requests.push(body);
    if (requests.length === 1) {
      f.record.revision = 4;
      if (failure === "transport") return HttpResponse.error();
      return HttpResponse.json({}, { status: failure === "server" ? 503 : 200 });
    }
    return HttpResponse.json(receipt(f.id, body, "unchanged"));
  }));
  renderApp("/settings?tab=projects"); const dialog = await open();
  await userEvent.click(within(dialog).getByRole("button", { name: "Confirm branch change" }));
  await within(dialog).findByText(/The outcome is uncertain/);
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Resume branch change" }));
  expect(screen.getByLabelText("New branch")).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Retry same branch change" }));
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(requests[1]).toEqual(requests[0]);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
