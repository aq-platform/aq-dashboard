import { stubReactFlowDom } from "../../test/reactFlow";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { handlersFor } from "../../mocks/handlers";
import { renderApp } from "../../test/renderApp";

vi.mock("./scopedContracts", async importOriginal => ({ ...await importOriginal<object>(), scopedPlaybooks: true }));
const server = setupServer();
let writes: { method: string; path: string; body: unknown }[];
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => {
  server.resetHandlers(...handlersFor("default", { fixtures: true })); writes = [];
  server.events.on("request:start", async ({ request }) => {
    if (request.method !== "GET" && new URL(request.url).pathname.startsWith("/api/playbooks/library")) writes.push({ method: request.method, path: new URL(request.url).pathname + new URL(request.url).search, body: request.method === "DELETE" ? null : await request.clone().json() });
  });
});
afterEach(() => { server.resetHandlers(); server.events.removeAllListeners(); });
afterAll(() => server.close());
async function editDescription() {
  await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Description Markdown" }), { target: { value: "  # Revised\n\nExact Markdown.\n" } });
}

test("Save sends exact Markdown at its read revision without compiling; Not now retains edited status", async () => {
  const app = renderApp("/playbooks?playbook=recovery&playbookTab=description");
  await editDescription();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByText("Compile your changes to this playbook?");
  expect(writes).toEqual([{ method: "PUT", path: "/api/playbooks/library/recovery/description", body: { markdown: "  # Revised\n\nExact Markdown.\n", expected_revision: 1 } }]);
  await userEvent.click(screen.getByRole("button", { name: "Not now" }));
  expect(screen.getByRole("treeitem", { name: "Recovery Edited and not compiled" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: "Workflow" }));
  await userEvent.click(screen.getByRole("tab", { name: "Description" }));
  expect(await screen.findByText("Exact Markdown.")).toBeInTheDocument();
  expect(app.router.state.location.search).toContain("playbookTab=description");
});

test("Compile is a separate request using the saved revision and shows compiling", async () => {
  renderApp("/playbooks?playbook=recovery&playbookTab=description");
  await editDescription();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  const prompt = await screen.findByRole("region", { name: "Compile saved changes" });
  await userEvent.click(within(prompt).getByRole("button", { name: "Compile" }));
  expect(await screen.findByRole("treeitem", { name: "Recovery Compiling" })).toBeInTheDocument();
  expect(writes[1]).toEqual({ method: "POST", path: "/api/playbooks/library/recovery/compiles", body: { expected_revision: 2 } });
});

test("a stale save preserves the draft and requires explicit reload", async () => {
  server.use(http.put("/api/playbooks/library/recovery/description", () => HttpResponse.json({ error: "conflict", message: "changed" }, { status: 409 })));
  renderApp("/playbooks?playbook=recovery&playbookTab=description");
  await editDescription(); await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your edits are preserved");
  expect(screen.getByRole("textbox")).toHaveValue("  # Revised\n\nExact Markdown.\n");
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Reload description" }));
  expect(await screen.findByText("Fixture description for Recovery.")).toBeInTheDocument();
  expect(writes).toHaveLength(1);
});

test.each([[null, null], ["p1", "p1"], ["p1", "00000000-0000-0000-0000-000000000001"]])("Add presets %s, creates in chosen scope %s and opens Description", async (project, chosen) => {
  const app = renderApp(`/playbooks${project ? "?scope=project:p1" : ""}`);
  await userEvent.click(await screen.findByRole("button", { name: "+ Add playbook" }));
  expect(within(screen.getByRole("dialog", { name: "Add playbook" })).getByLabelText("Scope")).toHaveValue(project ?? "");
  if (chosen !== project) await userEvent.selectOptions(within(screen.getByRole("dialog", { name: "Add playbook" })).getByLabelText("Scope"), chosen ?? "");
  await userEvent.type(screen.getByLabelText("Name"), "New policy");
  await userEvent.type(screen.getByLabelText("Purpose"), "Handle requests");
  await userEvent.click(screen.getByRole("button", { name: "Add playbook" }));
  await waitFor(() => expect(screen.getByRole("tab", { name: "Description" })).toHaveAttribute("aria-selected", "true"));
  expect(await screen.findByRole("region", { name: "New policy" })).toBeInTheDocument();
  expect(writes).toEqual([{ method: "POST", path: "/api/playbooks/library/", body: { name: "New policy", purpose: "Handle requests", scope: chosen ? { kind: "project", project_id: chosen } : { kind: "server" } } }]);
  const query = new URLSearchParams(app.router.state.location.search);
  expect(query.get("playbook")).toBeTruthy();
  expect(query.get("playbookTab")).toBe("description");
  if (chosen) expect(query.get("scope")).toBe(`project:${chosen}`);
});

test("delete refusal lists every assignment, including default, with Settings links", async () => {
  renderApp("/playbooks?playbook=recovery");
  await userEvent.click(await screen.findByRole("button", { name: "Delete playbook" }));
  expect(writes).toHaveLength(0);
  await userEvent.click(screen.getByRole("button", { name: "Delete" }));
  const list = await screen.findByRole("list", { name: "Playbook assignments" });
  const links = within(list).getAllByRole("link");
  expect(links).toHaveLength(3);
  expect(links[0]).toHaveTextContent("Server default · default");
  for (const [i, role] of ["default", "developer", "reviewer"].entries()) {
    const target = new URL(links[i]!.getAttribute("href")!, "http://localhost");
    expect(target.pathname).toBe("/settings");
    expect(target.searchParams.get("tab")).toBe("playbooks");
    expect(target.searchParams.get("role")).toBe(role);
    expect(target.searchParams.get("scope")).toBe(i === 0 ? "all" : `project:p${i}`);
  }
  expect(writes).toEqual([{ method: "DELETE", path: "/api/playbooks/library/recovery?expected_revision=1", body: null }]);
});

test("delete cancellation sends nothing, and successful 204 removes the selection and tree node", async () => {
  const app = renderApp("/playbooks?playbook=edited");
  await userEvent.click(await screen.findByRole("button", { name: "Delete playbook" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(writes).toHaveLength(0);
  await userEvent.click(screen.getByRole("button", { name: "Delete playbook" }));
  await userEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(screen.queryByRole("treeitem", { name: "Edited workflow Edited and not compiled" })).not.toBeInTheDocument());
  expect(app.router.state.location.search).not.toContain("playbook=");
});

test("dirty text warns on tab changes, child selection, Back and reload; Stay retains text", async () => {
  const app = renderApp("/playbooks?playbook=recovery");
  await userEvent.click(await screen.findByRole("tab", { name: "Description" }));
  await editDescription();
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event); expect(event.defaultPrevented).toBe(true);
  for (const leave of [() => userEvent.click(screen.getByRole("tab", { name: "Workflow" })), () => userEvent.click(screen.getByText("Review child", { selector: "strong" })), () => act(() => app.router.navigate(-1))]) {
    await leave();
    await screen.findByRole("alertdialog", { name: "Leave with unsaved changes?" });
    await userEvent.click(screen.getByRole("button", { name: "Stay" }));
    expect(screen.getByRole("textbox")).toHaveValue("  # Revised\n\nExact Markdown.\n");
  }
  await act(() => app.router.navigate("/settings"));
  await userEvent.click(await screen.findByRole("button", { name: "Leave without saving" }));
  await waitFor(() => expect(app.router.state.location.pathname).toBe("/settings"));
  expect(writes).toHaveLength(0);
});

let restoreGraphDom: () => void;
beforeAll(() => { restoreGraphDom = stubReactFlowDom(); });
afterAll(() => restoreGraphDom());
