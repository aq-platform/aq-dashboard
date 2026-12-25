import { stubReactFlowDom } from "../../test/reactFlow";
import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { handlersFor } from "../../mocks/handlers";
import { renderApp } from "../../test/renderApp";
import { scopedGraphFixture } from "./scopedPlaybookFixtures";
import type { ScopedStep } from "./scopedContracts";

vi.mock("./scopedContracts", async importOriginal => ({ ...await importOriginal<object>(), scopedPlaybooks: true }));
const server = setupServer();
const scroll = vi.fn();
const call = (id: string, target: string, title: string): ScopedStep => {
  const original = scopedGraphFixture.steps.find(step => step.kind === "call")!;
  if (original.kind !== "call") throw new Error("Missing fixture");
  return { ...original, id, title, detail: { ...original.detail, playbook_id: target } };
};
beforeAll(() => {
  server.listen({ onUnhandledFrame: "error" });
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scroll });
});
beforeEach(() => {
  scroll.mockClear();
  server.resetHandlers(...handlersFor("default", { fixtures: true }));
  for (const [id, step] of [["recovery", call("publish", "review", "Publish")], ["review", call("ship", "routing", "Ship")]] as const) {
    server.use(http.get(`/api/playbooks/library/${id}/graph`, () => HttpResponse.json({ ...scopedGraphFixture, entries: { main: step.id }, steps: [{ ...step, exits: [], error_exit: null }], chains: [] })));
  }
});
afterAll(() => { server.close(); delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView; });

async function selectedTree(name: RegExp) {
  expect(await screen.findByRole("treeitem", { name })).toHaveAttribute("aria-selected", "true");
}
test("double click, inspector button and Enter follow IDs, retain every hop and restore caller steps with history", async () => {
  const { router } = renderApp("/playbooks?playbook=recovery");
  const publishNode = await screen.findByRole("button", { name: "Call playbook Start Publish" });
  act(() => screen.getByRole("treeitem", { name: /^Recovery / }).focus());
  await userEvent.keyboard("{ArrowLeft}");
  expect(screen.queryByRole("treeitem", { name: /^Review child / })).not.toBeInTheDocument();
  fireEvent.doubleClick(publishNode);
  const ship = await screen.findByRole("button", { name: "Call playbook Start Ship" });
  await selectedTree(/^Review child /);
  expect(router.state.location.search).toContain("playbook=review");
  expect(screen.getByRole("navigation", { name: "Playbook call trail" })).toHaveTextContent('Recovery > step "Publish" > Review child');
  fireEvent.click(ship);
  const open = screen.getByRole("button", { name: "Open called playbook" });
  act(() => screen.getByRole("heading", { name: /^Ship$/ }).focus());
  await userEvent.tab(); // Close step details
  await userEvent.tab();
  expect(open).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await screen.findByRole("button", { name: "Join Start First join" });
  await selectedTree(/^Routing /);
  const destination = router.state.location.search;
  expect(screen.getByRole("navigation", { name: "Playbook call trail" })).toHaveTextContent('Recovery > step "Publish" > Review child > step "Ship" > Routing');
  await act(() => router.navigate(-1));
  expect(await screen.findByRole("button", { name: "Call playbook Start Ship", pressed: true })).toHaveFocus();
  await act(() => router.navigate(-1));
  expect(await screen.findByRole("button", { name: "Call playbook Start Publish", pressed: true })).toHaveFocus();
  await act(() => router.navigate(1));
  await screen.findByRole("button", { name: "Call playbook Start Ship" });
  await act(() => router.navigate(1));
  expect(router.state.location.search).toBe(destination);
  await userEvent.click(await screen.findByRole("link", { name: 'step "Publish"' }));
  const publish = await screen.findByRole("button", { name: "Call playbook Start Publish", pressed: true });
  expect(publish).toHaveFocus();
  expect(screen.queryByRole("navigation", { name: "Playbook call trail" })).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  await screen.findByRole("button", { name: "Call playbook Start Ship" });
  await selectedTree(/^Review child /);
});

test("trail survives direct URL loading and Called by selects the caller step", async () => {
  const trail = JSON.stringify([{ playbook: "recovery", name: "Recovery", step: "publish", title: "Publish" }]);
  server.use(http.get("/api/playbooks/library/review", async () => {
    const { scopedFixtures } = await import("../../mocks/scopedPlaybooks");
    return HttpResponse.json({ ...scopedFixtures.find(p => p.id === "review"), called_by: [{ playbook_id: "recovery", playbook_name: "Recovery", step_id: "publish" }] });
  }));
  renderApp(`/playbooks?playbook=review&callTrail=${encodeURIComponent(trail)}`);
  const trailNav = await screen.findByRole("navigation", { name: "Playbook call trail" });
  expect(within(trailNav).getByRole("link", { name: 'step "Publish"' })).toHaveAttribute("href", "/playbooks?playbook=recovery&step=publish");
  await userEvent.click(screen.getByRole("link", { name: "Recovery · publish" }));
  expect(await screen.findByRole("button", { name: "Call playbook Start Publish", pressed: true })).toHaveFocus();
});


test("calling the same playbook creates another hop and resets its workflow selection", async () => {
  server.use(http.get("/api/playbooks/library/recovery/graph", () => HttpResponse.json({ ...scopedGraphFixture, entries: { main: "again" }, steps: [{ ...call("again", "recovery", "Repeat"), exits: [], error_exit: null }], chains: [] })));
  const { router } = renderApp("/playbooks?playbook=recovery");
  fireEvent.click(await screen.findByRole("button", { name: "Call playbook Start Repeat" }));
  await userEvent.click(screen.getByRole("button", { name: "Open called playbook" }));
  expect(await screen.findByRole("button", { name: "Call playbook Start Repeat", pressed: false })).toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Playbook call trail" })).toHaveTextContent('Recovery > step "Repeat" > Recovery');
  await act(() => router.navigate(-1));
  expect(await screen.findByRole("button", { name: "Call playbook Start Repeat", pressed: true })).toHaveFocus();
});


test("a call to another project opens its graph and tree selection, and Back restores the project scope", async () => {
  server.use(http.get("/api/playbooks/library/project-child/graph", () => HttpResponse.json({ ...scopedGraphFixture, entries: { main: "cross-project" }, steps: [{ ...call("cross-project", "second-project", "Other project"), exits: [], error_exit: null }], chains: [] })));
  const { router } = renderApp("/playbooks?scope=project:p1&playbook=project-child");
  const node = await screen.findByRole("button", { name: "Call playbook Start Other project" });
  act(() => node.focus());
  await userEvent.keyboard("{Enter}");
  await screen.findByRole("button", { name: "Join Start First join" });
  await selectedTree(/^Second project policy /);
  expect(new URLSearchParams(router.state.location.search).has("scope")).toBe(false);
  await act(() => router.navigate(-1));
  expect(await screen.findByRole("button", { name: "Call playbook Start Other project", pressed: true })).toHaveFocus();
  expect(new URLSearchParams(router.state.location.search).get("scope")).toBe("project:p1");
});

let restoreGraphDom: () => void;
beforeAll(() => { restoreGraphDom = stubReactFlowDom(); });
afterAll(() => restoreGraphDom());
