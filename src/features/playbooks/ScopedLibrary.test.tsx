import { stubReactFlowDom } from "../../test/reactFlow";
import { readRetry } from "../../api/retry";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import bootstrap from "../../../contracts/proposed/bootstrap.json";
import confirmed from "../../../contracts/live/dashboard-actions/fixtures/operation-confirmed.json";
import { handlersFor } from "../../mocks/handlers";
import { renderApp } from "../../test/renderApp";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => server.resetHandlers(...handlersFor("default", { fixtures: true })));
afterEach(() => server.events.removeAllListeners());
afterAll(() => server.close());

test("scoped tree nests children, exposes all statuses and supports arrow navigation", async () => {
  renderApp("/playbooks");
  const tree = await screen.findByRole("tree", { name: "Scoped playbooks" });
  expect(within(tree).getAllByRole("treeitem").filter(el => el.parentElement?.parentElement === tree).map(el => el.getAttribute("aria-label"))).toEqual(["Server", "p1", "p2"]);
  const recovery = within(tree).getByRole("treeitem", { name: "Recovery Needs an answer" });
  const child = within(recovery.parentElement!).getByRole("treeitem", { name: "Review child Needs an answer · 2 differing cases" });
  for (const status of ["Compiling", "Edited and not compiled", "Failed", "Not compiled"]) expect(within(tree).getByText(status)).toBeInTheDocument();
  act(() => recovery.focus());
  await userEvent.keyboard("{ArrowDown}"); expect(child).toHaveFocus();
  await userEvent.keyboard("{ArrowUp}"); expect(recovery).toHaveFocus();
  await userEvent.keyboard("{Home}"); expect(within(tree).getByRole("treeitem", { name: "Server" })).toHaveFocus();
  await userEvent.keyboard("{End}"); expect(within(tree).getByRole("treeitem", { name: "Second project policy Compiled" })).toHaveFocus();
  act(() => recovery.focus());
  await userEvent.keyboard("{ArrowRight}"); expect(child).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}"); expect(recovery).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}"); expect(recovery).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("{ArrowRight}{ArrowRight}{Enter}");
  expect(await screen.findByRole("button", { name: "Finish Start Child result" })).toBeInTheDocument();
});

test("selecting a child reads its own graph by ID; Back restores the parent", async () => {
  const reads: string[] = [];
  server.events.on("request:start", ({ request }) => { const url = new URL(request.url); if (url.pathname.endsWith("/graph")) reads.push(url.pathname + url.search); });
  const { router } = renderApp("/playbooks?playbook=recovery");
  await screen.findByRole("button", { name: "Join Start First join" });
  await userEvent.click(screen.getByText("Review child", { selector: "strong" }));
  expect(await screen.findByRole("button", { name: "Finish Start Child result" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Join Start First join" })).not.toBeInTheDocument();
  expect(router.state.location.search).toBe("?playbook=review");
  expect(reads).toContain("/api/playbooks/library/review/graph");
  expect(reads.every(path => !path.includes("compile="))).toBe(true);
  await act(() => router.navigate(-1));
  expect(await screen.findByRole("button", { name: "Join Start First join" })).toBeInTheDocument();
  expect(router.state.location.search).toBe("?playbook=recovery");
});

test("direct child URL loads the child; header has five linked lists and tabs", async () => {
  renderApp("/playbooks?playbook=review");
  await screen.findByRole("button", { name: "Finish Start Child result" });
  for (const label of ["Calls", "Reacts to", "Takes", "Ends with", "Called by"]) {
    const term = screen.getByText(label, { selector: "dt" });
    expect(within(term.nextElementSibling as HTMLElement).getAllByRole("link").length).toBeGreaterThan(0);
  }
  expect(screen.getByRole("link", { name: "Recovery · review" })).toHaveAttribute("href", "/playbooks?playbook=recovery&step=review");
  for (const name of ["Workflow", "Description", "Compile", "Versions"]) expect(screen.getByRole("tab", { name })).toBeInTheDocument();
  screen.getByRole("tab", { name: "Workflow" }).focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(screen.getByRole("tab", { name: "Description" })).toHaveFocus();
  expect(await screen.findByRole("link", { name: "parent’s description" })).toHaveAttribute("href", "/playbooks?playbook=recovery&playbookTab=description");
  expect(await screen.findByText("Fixture description for Recovery.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  expect(screen.queryByText("Other versions")).not.toBeInTheDocument();
});

test("project scope orders its group before Server and excludes other projects", async () => {
  renderApp("/playbooks?scope=project:p1");
  const tree = await screen.findByRole("tree");
  const groups = within(tree).getAllByRole("treeitem").filter(el => el.parentElement?.parentElement === tree);
  expect(groups).toHaveLength(2);
  expect(groups[1]).toHaveAccessibleName("Server");
  expect(within(groups[0]!.parentElement!).getByText("Project child")).toBeInTheDocument();
  expect(within(tree).queryByText("Second project policy")).not.toBeInTheDocument();
});

test("every join stays selectable inside a labelled chain", async () => {
  renderApp("/playbooks?playbook=recovery");
  const first = await screen.findByRole("button", { name: "Join Start First join" });
  expect(document.querySelector(".react-flow__node-step .card[data-kind=join]")).toBeInTheDocument();
  expect(screen.getByRole("list", { name: "Workflow chains" })).toHaveTextContent("Recovery attempts");
  expect(screen.getByRole("button", { name: "Zoom in" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Fit view" })).toBeInTheDocument();
  fireEvent.click(first);
  expect(screen.getByRole("complementary", { name: "Step details" })).toHaveTextContent("join-one");
  fireEvent.click(screen.getByRole("button", { name: "Join Second join" }));
  expect(screen.getByRole("complementary", { name: "Step details" })).toHaveTextContent("join-two");
});

test("empty and failed library reads have explicit states", async () => {
  server.use(http.get("/api/playbooks/library/", () => HttpResponse.json({ items: [] })));
  const app = renderApp("/playbooks");
  await screen.findByText("No playbooks in this scope.");
  server.use(http.get("/api/playbooks/library/", () => new HttpResponse(null, { status: 503 })));
  await act(() => app.queryClient.invalidateQueries());
  expect(await screen.findByRole("alert")).toBeInTheDocument();
});

async function openCompile(id = "recovery") {
  const app = renderApp(`/playbooks?playbook=${id}`);
  await userEvent.click(await screen.findByRole("tab", { name: "Compile" }));
  return { ...app, panel: within(screen.getByRole("tabpanel", { name: "Compile" })) };
}

test("compile feedback compares both child differences and opens the selected workflow step", async () => {
  const { panel, router } = await openCompile();
  expect(await panel.findByText("Abilities changed")).toBeInTheDocument();
  expect(panel.getByText(/Fixture supervisor/)).toBeInTheDocument();
  const [first, second] = panel.getAllByRole("article").map(card => within(card));
  expect(first!.getByText("Review a retained source")).toBeInTheDocument();
  expect(first!.getByText("A source receipt is available.")).toBeInTheDocument();
  expect(first!.getByText(/Call input changed/)).toBeInTheDocument();
  expect(first!.getByText("Expected").nextElementSibling).toHaveTextContent('"receipt": "original"');
  expect(first!.getByText("Actual").nextElementSibling).toHaveTextContent('"receipt": "updated"');
  expect(second!.getByText("Review without a receipt")).toBeInTheDocument();
  expect(second!.getByText("The source receipt is missing.")).toBeInTheDocument();
  expect(second!.getByText("Outcome changed")).toBeInTheDocument();
  expect(second!.getByText("Expected").nextElementSibling).toHaveTextContent('"needs_review"');
  expect(second!.getByText("Actual").nextElementSibling).toHaveTextContent('"completed"');
  expect(await panel.findAllByRole("link", { name: "Review child · child-only" })).toHaveLength(2);
  await userEvent.click(second!.getByRole("link", { name: "Review child · child-only" }));
  expect(router.state.location.search).toBe("?playbook=review&step=child-only");
  expect(await screen.findByRole("tab", { name: "Workflow" })).toHaveAttribute("aria-selected", "true");
  const step = await screen.findByRole("button", { name: "Finish Start Child result", pressed: true });
  expect(step).toHaveFocus();
  expect(screen.getByRole("complementary", { name: "Step details" })).toHaveTextContent("child-only");
  await act(() => router.navigate(-1));
  expect(await screen.findByRole("tabpanel", { name: "Compile" })).toBeInTheDocument();
});

test.each([
  ["Keep the old behaviour", "keep", "The previous behaviour was kept."],
  ["This change is intended", "intended", "Saved"],
])("%s sends a single answer and refreshes feedback and tree status", async (label, answer, status) => {
  const posted: unknown[] = [];
  server.use(http.post("/api/playbooks/library/recovery/compiles/recovery-review/answer", async ({ request }) => {
    posted.push(await request.clone().json());
  }));
  const { panel } = await openCompile();
  await userEvent.click(await panel.findByRole("button", { name: label }));
  expect(await panel.findByText(status)).toBeInTheDocument();
  expect(posted).toEqual([{ answer }]);
  expect(panel.queryByRole("article")).not.toBeInTheDocument();
  expect(await screen.findByRole("treeitem", { name: "Review child Compiled · 0 differing cases" })).toBeInTheDocument();
});

test("compile again sends the playbook revision and reports a running attempt", async () => {
  const posted: unknown[] = [];
  server.use(http.post("/api/playbooks/library/recovery/compiles", async ({ request }) => {
    posted.push(await request.clone().json());
  }));
  const { panel } = await openCompile();
  const again = await panel.findByRole("button", { name: "Compile again" });
  await userEvent.click(again);
  expect(await panel.findByText("Compiling")).toBeInTheDocument();
  expect(again).toBeDisabled();
  expect(posted).toEqual([{ expected_revision: 1 }]);
});

test("versions shows all attempts, reads the saved description and graph, and confirms restore", async () => {
  const confirmation = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const posts: string[] = [];
  server.events.on("request:start", ({ request }) => { if (request.method === "POST") posts.push(new URL(request.url).pathname); });
  try {
    renderApp("/playbooks?playbook=recovery");
    await userEvent.click(await screen.findByRole("tab", { name: "Versions" }));
    const history = await screen.findByRole("list", { name: "Compile history" });
    const rows = within(history).getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    const times = rows.map(row => row.querySelector("time")!.dateTime);
    expect(times).toEqual([...times].sort().reverse());
    expect(rows[0]).toHaveTextContent("Needs an answer");
    expect(rows[1]).toHaveTextContent("Active version");
    expect(rows[1]).toHaveTextContent("Edited by Fixture editor (supervisor)");
    expect(rows[2]).toHaveTextContent("The proposed changes were declined.");
    expect(rows[3]).toHaveTextContent("The description did not provide enough detail to compile.");
    const older = within(rows[4]!);
    expect(older.getByText(/Fixture agent/)).toBeInTheDocument();
    await userEvent.click(older.getByRole("button", { name: /View version/ }));
    expect(await older.findByText("Review the recovery result before returning the receipt.")).toBeInTheDocument();
    expect(await older.findByRole("button", { name: "Finish Start Return original receipt" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Join Start First join" })).not.toBeInTheDocument();
    const restore = older.getByRole("button", { name: "Restore this version" });
    await userEvent.click(restore);
    expect(confirmation).toHaveBeenCalledTimes(1);
    expect(posts).toEqual([]);
    await userEvent.click(restore);
    expect(await older.findByText("Active version")).toBeInTheDocument();
    expect(confirmation).toHaveBeenCalledTimes(2);
    expect(posts).toEqual(["/api/playbooks/library/recovery/compiles/recovery-original/restore"]);
    await userEvent.click(screen.getByRole("tab", { name: "Workflow" }));
    expect(await screen.findByRole("button", { name: "Finish Start Return original receipt" })).toBeInTheDocument();
  } finally {
    confirmation.mockRestore();
  }
});

test.each([
  ["refused", "Compile refused", "The proposed changes were declined."],
  ["unable", "Could not compile", "The description did not provide enough detail to compile."],
  ["failed", "Compile failed", "The compiler stopped before saving a workflow."],
])("shows the %s compile's message as text", async (status, label, message) => {
  server.use(http.get("/api/playbooks/library/recovery/compiles", () => HttpResponse.json({ items: [{
    id: "outcome", status, by: { kind: "owner", name: "Fixture owner" }, message, differences: [], abilities_changed: false,
  }] })));
  const { panel } = await openCompile();
  expect(await panel.findByText(message)).toBeInTheDocument();
  expect(panel.getByText(label)).toBeInTheDocument();
});

test("manual starts require an explicit project and pin the active source revision and digest", async () => {
  const names = ["playbooks.inspect", "dashboard.actions", "playbooks.runs.start"];
  const posts: unknown[] = [];
  server.use(http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data, capabilities: [
    ...bootstrap.data.capabilities.filter(c => !names.includes(c.name)),
    ...names.map(name => ({ name, version: "1", enabled: true })),
  ] } })), http.post("/api/v1/actions", async ({ request }) => {
    const body = await request.json() as { operation_id: string };
    posts.push(body);
    return HttpResponse.json({ ...confirmed, data: { ...confirmed.data, operation_id: body.operation_id,
      subject_refs: [{ type: "playbook_binding", id: "recovery" }], receipt_refs: [{ type: "playbook_operation", id: body.operation_id }], affected_entities: [] } });
  }));
  const { router } = renderApp("/playbooks?playbook=recovery");
  expect(await screen.findByRole("button", { name: "Start run" })).toBeDisabled();
  const project = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  await act(() => router.navigate(`/playbooks?playbook=recovery&scope=project:${project}`));
  await userEvent.click(await screen.findByRole("button", { name: "Start run" }));
  const dialog = await screen.findByRole("dialog", { name: "Start run" });
  expect(within(dialog).getByLabelText("Entry")).toHaveValue("main");
  await userEvent.click(within(dialog).getByRole("button", { name: "Submit" }));
  expect(await within(dialog).findByText("Run start confirmed")).toBeInTheDocument();
  expect(posts).toMatchObject([{ kind: "playbook.run.start", subject: { type: "playbook_binding", id: "recovery", revision: "1" },
    expected_versions: { playbook_binding: "1" }, payload: { binding: "recovery", artifact: "recovery-current", entry: "main", inputs: {}, expected_version: "1", project_id: project } }]);
});

test("a source line opens the description and focuses the corresponding passage", async () => {
  renderApp("/playbooks?playbook=recovery");
  fireEvent.click(await screen.findByRole("button", { name: "Join Start First join" }));
  await userEvent.click(screen.getByRole("link", { name: "Line 3" }));
  expect(await screen.findByText("Fixture description for Recovery.")).toHaveFocus();
  expect(screen.getByRole("tab", { name: "Description" })).toHaveAttribute("aria-selected", "true");
});

test("an uncompiled playbook stays readable without a missing graph request", async () => {
  const reads: string[] = [];
  server.events.on("request:start", ({ request }) => { if (request.url.endsWith("/graph")) reads.push(request.url); });
  renderApp("/playbooks?playbook=new");
  expect(await screen.findByText(/No compiled workflow yet/)).toBeVisible();
  expect(reads).toEqual([]);
});

test("a direct Description step link loads its source on a cold cache", async () => {
  renderApp("/playbooks?playbook=recovery&playbookTab=description&step=join-one");
  await screen.findByText("Fixture description for Recovery.");
  await waitFor(() => expect(screen.getByText("Fixture description for Recovery.")).toHaveFocus());
  expect(screen.getByText("Fixture description for Recovery.")).toHaveAttribute("data-source-line", "3");
});

test("opening Description without a step does not fetch the graph", async () => {
  const reads: string[] = [];
  server.events.on("request:start", ({ request }) => { if (request.url.endsWith("/graph")) reads.push(request.url); });
  renderApp("/playbooks?playbook=recovery&playbookTab=description");
  expect(await screen.findByText("Fixture description for Recovery.")).toBeVisible();
  expect(reads).toEqual([]);
});

test("scoped library reads recover from capacity limits and stop on denial", async () => {
  let reads = 0;
  server.use(http.get("/api/playbooks/library/", () => {
    reads++;
    return reads === 2 ? HttpResponse.json({ items: [] }) : new HttpResponse(null, { status: reads === 1 ? 429 : 403 });
  }));
  const { queryClient } = renderApp("/playbooks");
  queryClient.setDefaultOptions({ queries: { ...readRetry, retryDelay: 0 } });
  await screen.findByText("No playbooks in this scope.");
  expect(reads).toBe(2);
  await act(() => queryClient.invalidateQueries());
  await screen.findByRole("alert");
  expect(reads).toBe(3);
});

test("scoped description shows read capacity busy while retrying 429 read_capacity", async () => {
  server.use(http.get("/api/playbooks/library/:id/description", () =>
    HttpResponse.json({ code: "playbook_capacity_exhausted", reason: "read_capacity", message: "too many reads" }, { status: 429, headers: { "Retry-After": "1" } }),
  ));
  renderApp("/playbooks?playbook=recovery&playbookTab=description");
  expect(await screen.findByText("Playbook read capacity is busy, retrying automatically…")).toBeVisible();
});

let restoreGraphDom: () => void;
beforeAll(() => { restoreGraphDom = stubReactFlowDom(); });
afterAll(() => restoreGraphDom());

// Exercise the real route with no scopedContracts mock: build flags must never
// disconnect the tree or switch the selected playbook back to the old cards.
test("default library keeps the tree and current graph together", async () => {
  const { router } = renderApp("/playbooks");
  const tree = await screen.findByRole("tree", { name: "Scoped playbooks" });
  expect(within(tree).getByRole("treeitem", { name: "Server" })).toBeVisible();
  expect(within(tree).getByRole("treeitem", { name: "p1" })).toBeVisible();
  await userEvent.click(within(tree).getByText("Review child", { selector: "strong" }));
  const node = await screen.findByRole("button", { name: "Finish Start Child result" });
  expect(router.state.location.search).toBe("?playbook=review");
  expect(node).toHaveClass("react-flow__node-step");
  expect(node.querySelector('.card[data-kind="return"] strong')).toHaveTextContent("Child result");
  expect(node.querySelector(".kind svg")).toBeInTheDocument();
  const diagram = screen.getByRole("region", { name: "Workflow diagram" });
  for (const name of ["Zoom in", "Zoom out", "Fit view"]) expect(within(diagram).getByRole("button", { name })).toBeVisible();
  for (const name of ["Workflow", "Description", "Compile", "Versions"]) expect(screen.getByRole("tab", { name })).toBeVisible();
  for (const name of ["Calls", "Reacts to", "Takes", "Ends with", "Called by"]) expect(screen.getByText(name, { selector: "dt" })).toBeVisible();
  fireEvent.click(node);
  expect(screen.getByRole("complementary", { name: "Step details" })).toHaveTextContent("Child result");
});
