import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";
import { handlersFor } from "../../../mocks/handlers";
import { renderApp } from "../../../test/renderApp";
import { stubReactFlowDom } from "../../../test/reactFlow";
import { adaptSwarm } from "../../../api/adapters/swarm";
import { SWARM_MOCKUP } from "../../../mocks/swarm";
import { SERVER_TIME } from "../../../mocks/inspectionData";
import { SwarmTree } from "./SwarmTree";

const history = vi.hoisted(() => ({ on: false }));
vi.mock("../../../features/agents/historyFlag", () => ({ get AGENTS_HISTORY_ENABLED() { return history.on; } }));
afterEach(() => { history.on = false; });

const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => sessionStorage.clear());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

test.each(["/agents", "/agents/", "/agents?scope=project:example&select=node:worker&view=board"])("%s opens Swarm preserving query parameters", async (path) => {
  const { router } = renderApp(path);
  await waitFor(() => expect(router.state.location.pathname).toBe("/agents/swarm"));
  expect(router.state.location.search).toBe(new URL(path, "http://localhost").search);
  expect(await screen.findByRole("link", { name: "Swarm" })).toHaveAttribute("aria-current", "page");
});

test.each(["Primary", "Primary (compact)"])("Agents from %s navigation opens Swarm after visiting Terminals", async (navigation) => {
  const { router } = renderApp("/agents/terminals?scope=project:example");
  const terminals = await screen.findByRole("link", { name: "Terminals" });
  expect(terminals).toHaveAttribute("aria-current", "page");
  const nav = await screen.findByRole("navigation", { name: navigation });
  fireEvent.click(within(nav).getByRole("link", { name: "Agents" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/agents/swarm"));
  expect(new URLSearchParams(router.state.location.search).get("scope")).toBe("project:example");
  expect(await screen.findByRole("link", { name: "Swarm" })).toHaveAttribute("aria-current", "page");
});

test("Agents tabs are Swarm then Terminals while History is hidden", async () => {
  const { router } = renderApp("/agents/swarm?scope=project:example");
  const nav = await screen.findByRole("navigation", { name: "Agents views" });
  const links = within(nav).getAllByRole("link");
  expect(links.map(link => link.textContent)).toEqual(["Swarm", "Terminals"]);
  expect(links.map(link => link.getAttribute("href"))).toEqual([
    "/agents/swarm?scope=project%3Aexample",
    "/agents/terminals?scope=project%3Aexample",
  ]);
  expect(document.querySelector('a[href^="/agents/history"]')).toBeNull();
  for (const [name, path] of [["Terminals", "/agents/terminals"], ["Swarm", "/agents/swarm"]]) {
    fireEvent.click(screen.getByRole("link", { name: name }));
    await waitFor(() => expect(router.state.location.pathname).toBe(path));
    expect(await screen.findByRole("link", { name })).toHaveAttribute("aria-current", "page");
  }
});

test("restoring the flag brings back the History tab and route", async () => {
  history.on = true;
  const { router } = renderApp("/agents/swarm?scope=project:example");
  const nav = await screen.findByRole("navigation", { name: "Agents views" });
  const links = within(nav).getAllByRole("link");
  expect(links.map(link => link.textContent)).toEqual(["Swarm", "Terminals", "History"]);
  expect(links.map(link => link.getAttribute("href"))).toEqual([
    "/agents/swarm?scope=project%3Aexample",
    "/agents/terminals?scope=project%3Aexample",
    "/agents/history?scope=project%3Aexample",
  ]);
  fireEvent.click(screen.getByRole("link", { name: "History" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/agents/history"));
  await waitFor(() => expect(screen.getByRole("link", { name: "History" })).toHaveAttribute("aria-current", "page"));
});

test("swarm route selects the swarm tab", async () => {
  renderApp("/agents/swarm");
  const swarm = await screen.findByRole("link", { name: "Swarm" });
  expect(swarm).toHaveAttribute("aria-current", "page");
  expect(screen.queryByRole("link", { name: "History" })).toBeNull();
});

test.each(["/agents/history", "/agents/sessions"])("hidden History: %s redirects to Swarm preserving scope", async (path) => {
  const { router } = renderApp(`${path}?scope=project:example`);
  await waitFor(() => expect(router.state.location.pathname).toBe("/agents/swarm"));
  expect(router.state.location.search).toBe("?scope=project:example");
});

test("legacy sessions route redirects to history preserving scope when History is restored", async () => {
  history.on = true;
  const { router } = renderApp("/agents/sessions?scope=project:example");
  await waitFor(() => expect(router.state.location.pathname).toBe("/agents/history"));
  expect(router.state.location.search).toBe("?scope=project:example");
});

test.each([false, true])("swarm without capability degrades to a note; History link follows the flag (%s)", async (on) => {
  history.on = on;
  const { default: bootstrap } = await import("../../../../contracts/proposed/bootstrap.json");
  server.use(http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data, capabilities: bootstrap.data.capabilities.filter(c => c.name !== "swarm.read") } })));
  renderApp("/agents/swarm");
  expect(await screen.findByText(/Swarm is not available on this server\./)).toBeInTheDocument();
  expect(screen.queryAllByRole("link", { name: /History/ })).toHaveLength(on ? 2 : 0);
});

describe("swarm tree", () => {
  let restore: () => void;
  beforeAll(() => { restore = stubReactFlowDom(); });
  afterAll(() => restore());
  const view = adaptSwarm(SWARM_MOCKUP, SERVER_TIME);
  const tree = (onSelect = vi.fn()) => { render(<SwarmTree view={view} ready={6} selected={null} onSelect={onSelect} />); return onSelect; };

  test("renders every mockup state", async () => {
    tree();
    expect(await screen.findByRole("button", { name: /^desktop, local · 24 cores/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^laptop, local · offline/ })).toBeInTheDocument();
    // The hold is the node's own: its card gives the reason, its slot says holding rather than free, and the machine names it.
    expect(screen.getByRole("button", { name: /^studio-1, .*holding: Capability report expired/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^studio, local · .*holding: Capability report expired/ })).toHaveAttribute("data-state", "holding");
    expect(screen.getAllByRole("button", { name: /^Slot \d holding$/ }).map(b => b.getAttribute("data-kind"))).toEqual(["free", "free"]);
    expect(screen.getByRole("button", { name: /^boat vm-a, cloud · booting/ })).toBeInTheDocument();
    // One card per slot: local-1's three are busy, local-2 has one of its two free, and the holding node offers none.
    expect(screen.getAllByRole("button", { name: /^Slot \d free$/ }).map(b => b.getAttribute("aria-label"))).toEqual(["Slot 2 free"]);
    expect(screen.getAllByRole("button").filter(b => b.getAttribute("data-kind") === "agent")).toHaveLength(4);
    expect(screen.queryAllByRole("button", { name: /^waiting/ })).toHaveLength(0);
    expect(screen.getByRole("list", { name: "Legend" })).toBeInTheDocument();
  });
  test("offline machine renders dashed and greyed without meters", async () => {
    tree();
    const laptop = await screen.findByRole("button", { name: /^laptop, local · offline/ });
    expect(laptop).toHaveAttribute("data-state", "offline");
    expect(laptop.querySelector("[class*=meters]")).toBeNull();
    expect((await screen.findByRole("button", { name: /^desktop/ })).querySelector("[class*=meters]")).not.toBeNull();
  });
  test("codex pill has the provider ring", async () => {
    tree();
    expect(await screen.findByRole("button", { name: /^Refactor telemetry fast/ })).toHaveAttribute("data-provider", "codex");
    // Waiting agents are not drawn in the tree.
    expect(screen.queryAllByRole("button", { name: /^codex · fast/ })).toHaveLength(0);
  });
  test("clicking a card selects it", async () => {
    const onSelect = tree();
    fireEvent.click(await screen.findByRole("button", { name: /^desktop/ }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "machine", machineId: "desktop" });
  });
});

test("swarm status shows provider controls", async () => {
  server.use(http.get("/api/settings/swarm", () => HttpResponse.json({
    revision: "1", active_mode: "normal", normal: [{ provider: "codex", intelligence_class: "fast", limit: 2 }], reduced: [{ provider: "codex", intelligence_class: "fast", limit: 1 }],
    cells: [{ provider: "codex", intelligence_class: "fast", display_name: "Fast", normal_limit: 2, reduced_limit: 1, effective_limit: 2, running: 2, waiting: 3 }],
    unclassified: [{ provider: "codex", running: 1, waiting: 4 }], provider_limits: [], cell_limits: [],
  })));
  renderApp("/agents/swarm");
  expect(await screen.findByRole("slider", { name: "codex concurrent agents" })).toBeInTheDocument();
  expect(screen.queryByRole("switch", { name: "Reduced usage" })).not.toBeInTheDocument();
});

describe("desktop swarm split", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 1024px)", media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });
  afterEach(() => vi.unstubAllGlobals());

  test("keyboard clamps the split, persists it and retains the tree and properties", async () => {
    const app = renderApp("/agents/swarm");
    const handle = await screen.findByRole("separator", { name: "Resize swarm tree and properties" });
    const pane = screen.getByRole("complementary", { name: "Properties" });
    const stage = handle.parentElement!;
    await screen.findByRole("region", { name: "Swarm tree" });
    const tree = stage.firstElementChild;
    fireEvent.keyDown(handle, { key: "Home" });
    expect(handle.getAttribute("aria-valuenow")).toBe(handle.getAttribute("aria-valuemin"));
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(handle.getAttribute("aria-valuenow")).toBe(handle.getAttribute("aria-valuemin"));
    fireEvent.keyDown(handle, { key: "End" });
    expect(handle.getAttribute("aria-valuenow")).toBe(handle.getAttribute("aria-valuemax"));
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(handle.getAttribute("aria-valuenow")).toBe(handle.getAttribute("aria-valuemax"));
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    const saved = handle.getAttribute("aria-valuenow");
    expect(stage.firstElementChild).toBe(tree);
    expect(screen.getByRole("complementary", { name: "Properties" })).toBe(pane);
    expect(Object.keys(localStorage).some(key => key.startsWith("aq.swarm.tree-width:"))).toBe(true);
    app.unmount();
    renderApp("/agents/swarm");
    await waitFor(() => expect(screen.getByRole("separator")).toHaveAttribute("aria-valuenow", saved));
  });

  test("ignores another principal's preference and invalid stored values", async () => {
    const { default: bootstrap } = await import("../../../../contracts/proposed/bootstrap.json");
    localStorage.setItem("aq.swarm.tree-width:another-principal", "40");
    localStorage.setItem(`aq.swarm.tree-width:${bootstrap.data.principal.id}`, "not-a-width");
    renderApp("/agents/swarm");
    const handle = await screen.findByRole("separator");
    expect(handle).toHaveAttribute("aria-valuenow", "64");
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(localStorage.getItem("aq.swarm.tree-width:another-principal")).toBe("40");
    expect(Number(localStorage.getItem(`aq.swarm.tree-width:${bootstrap.data.principal.id}`))).toBeGreaterThan(50);
  });

  test("pointer capture resizes in either direction and cancellation clears drag styles", async () => {
    renderApp("/agents/swarm");
    const handle = await screen.findByRole("separator");
    const stage = handle.parentElement!;
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({ left: 0, width: 1000 } as DOMRect);
    handle.setPointerCapture = vi.fn();
    handle.releasePointerCapture = vi.fn();
    // jsdom needs a pointer event constructor to retain pointerId and clientX.
    vi.stubGlobal("PointerEvent", MouseEvent);
    fireEvent.pointerDown(handle, { button: 0, pointerId: 7, clientX: 500 });
    expect(handle.setPointerCapture).toHaveBeenCalled();
    expect(document.body.style.userSelect).toBe("none");
    fireEvent.pointerMove(handle, { pointerId: 7, clientX: 900 });
    expect(handle.getAttribute("aria-valuenow")).toBe(handle.getAttribute("aria-valuemax"));
    fireEvent.pointerMove(handle, { pointerId: 7, clientX: 10 });
    expect(handle.getAttribute("aria-valuenow")).toBe(handle.getAttribute("aria-valuemin"));
    fireEvent.pointerCancel(handle, { pointerId: 7 });
    expect(document.body.style.userSelect).toBe("");
    const cancelled = handle.getAttribute("aria-valuenow");
    fireEvent.pointerMove(handle, { pointerId: 7, clientX: 700 });
    expect(handle).toHaveAttribute("aria-valuenow", cancelled);
  });
});
