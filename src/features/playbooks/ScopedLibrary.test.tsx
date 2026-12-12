import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { handlersFor } from "../../mocks/handlers";
import { scopedPlaybookHandlers, resetScopedPlaybooks } from "../../mocks/scopedPlaybooks";
import { renderApp } from "../../test/renderApp";

vi.mock("./scopedContracts", async importOriginal => ({ ...await importOriginal<object>(), scopedPlaybooks: true }));
const server = setupServer(...scopedPlaybookHandlers, ...handlersFor("default", { fixtures: true }));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => resetScopedPlaybooks());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

test("scoped tree nests children, exposes all statuses and supports arrow navigation", async () => {
  renderApp("/playbooks");
  const tree = await screen.findByRole("tree", { name: "Scoped playbooks" });
  expect(within(tree).getAllByRole("treeitem").filter(el => el.parentElement === tree).map(el => el.getAttribute("aria-label"))).toEqual(["Server", "p1", "p2"]);
  const recovery = within(tree).getByRole("treeitem", { name: "Recovery, Compiled" });
  const child = within(recovery).getByRole("treeitem", { name: "Review child, Needs an answer, 2 differing cases" });
  for (const status of ["Compiling", "Edited and not compiled", "Failed", "Not compiled"]) expect(within(tree).getByText(status)).toBeInTheDocument();
  act(() => recovery.focus());
  await userEvent.keyboard("{ArrowDown}"); expect(child).toHaveFocus();
  await userEvent.keyboard("{ArrowUp}"); expect(recovery).toHaveFocus();
  await userEvent.keyboard("{Home}"); expect(within(tree).getByRole("treeitem", { name: "Server" })).toHaveFocus();
  await userEvent.keyboard("{End}"); expect(within(tree).getByRole("treeitem", { name: "Second project policy, Compiled" })).toHaveFocus();
  act(() => recovery.focus());
  await userEvent.keyboard("{ArrowRight}"); expect(child).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}"); expect(recovery).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}"); expect(recovery).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("{ArrowRight}{ArrowRight}{Enter}");
  expect(await screen.findByRole("button", { name: "return Child result" })).toBeInTheDocument();
});

test("selecting a child reads its own graph by ID; Back restores the parent", async () => {
  const reads: string[] = [];
  server.events.on("request:start", ({ request }) => { const url = new URL(request.url); if (url.pathname.endsWith("/graph")) reads.push(url.pathname + url.search); });
  const { router } = renderApp("/playbooks?playbook=recovery");
  await screen.findByRole("button", { name: "join First join" });
  await userEvent.click(screen.getByText("Review child", { selector: "strong" }));
  expect(await screen.findByRole("button", { name: "return Child result" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "join First join" })).not.toBeInTheDocument();
  expect(router.state.location.search).toBe("?playbook=review");
  expect(reads).toContain("/api/playbooks/review/graph");
  expect(reads.every(path => !path.includes("compile="))).toBe(true);
  await act(() => router.navigate(-1));
  expect(await screen.findByRole("button", { name: "join First join" })).toBeInTheDocument();
  expect(router.state.location.search).toBe("?playbook=recovery");
  server.events.removeAllListeners();
});

test("direct child URL loads the child; header has five linked lists and tabs", async () => {
  renderApp("/playbooks?playbook=review");
  await screen.findByRole("button", { name: "return Child result" });
  for (const label of ["Calls", "Reacts to", "Takes", "Ends with", "Called by"]) {
    const term = screen.getByText(label, { selector: "dt" });
    expect(within(term.nextElementSibling as HTMLElement).getAllByRole("link").length).toBeGreaterThan(0);
  }
  expect(screen.getByRole("link", { name: "Recovery · review" })).toHaveAttribute("href", "/playbooks?playbook=recovery");
  for (const name of ["Workflow", "Description", "Compile", "Versions"]) expect(screen.getByRole("tab", { name })).toBeInTheDocument();
  screen.getByRole("tab", { name: "Workflow" }).focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(screen.getByRole("tab", { name: "Description" })).toHaveFocus();
  expect(await screen.findByRole("link", { name: "parent’s description" })).toHaveAttribute("href", "/playbooks?playbook=recovery&tab=description");
  expect(await screen.findByText("Fixture description for Recovery.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  expect(screen.queryByText("Other versions")).not.toBeInTheDocument();
});

test("project scope orders its group before Server and excludes other projects", async () => {
  renderApp("/playbooks?scope=project:p1");
  const tree = await screen.findByRole("tree");
  const groups = within(tree).getAllByRole("treeitem").filter(el => el.parentElement === tree);
  expect(groups).toHaveLength(2);
  expect(groups[1]).toHaveAccessibleName("Server");
  expect(within(groups[0]!).getByText("Project child")).toBeInTheDocument();
  expect(within(tree).queryByText("Second project policy")).not.toBeInTheDocument();
});

test("every join stays selectable inside a labelled chain", async () => {
  renderApp("/playbooks?playbook=recovery");
  const first = await screen.findByRole("button", { name: "join First join" });
  expect(document.querySelector(".graph svg rect")).toBeInTheDocument();
  expect(screen.getByText("Recovery attempts", { selector: "text" })).toBeInTheDocument();
  await userEvent.click(first);
  expect(screen.getByRole("region", { name: "Step details" })).toHaveTextContent("join-one");
  await userEvent.click(screen.getByRole("button", { name: "join Second join" }));
  expect(screen.getByRole("region", { name: "Step details" })).toHaveTextContent("join-two");
});

test("empty and failed library reads have explicit states", async () => {
  server.use(http.get("/api/playbooks/", () => HttpResponse.json({ items: [] })));
  const app = renderApp("/playbooks");
  await screen.findByText("No playbooks in this scope.");
  server.use(http.get("/api/playbooks/", () => new HttpResponse(null, { status: 503 })));
  await act(() => app.queryClient.invalidateQueries());
  expect(await screen.findByRole("alert")).toBeInTheDocument();
});
