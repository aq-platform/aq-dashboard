import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { vi, test, expect, beforeAll, afterAll, afterEach, beforeEach } from "vitest";
import { handlersFor } from "../mocks/handlers";
import { renderApp } from "../test/renderApp";
import type { HostV1 } from "./hostApi";

const fixtures = vi.hoisted(() => ({ importModule: vi.fn(), log: vi.fn(), afterPaint: vi.fn(async () => {}) }));
vi.mock("./runtime", async importOriginal => {
  const original = await importOriginal<typeof import("./runtime")>();
  return { ...original, PluginRuntime: class extends original.PluginRuntime {
    constructor(deps: import("./runtime").RuntimeDependencies) {
      super({ ...deps, ...fixtures });
    }
  } };
});
const server = setupServer(...handlersFor("default", { fixtures: true }));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());
afterEach(() => { server.resetHandlers(); vi.restoreAllMocks(); });
const descriptor = (name: string, host_api = 1) => ({ name, version: "1", host_api, commands: [], entry: `/plugin-assets/${name}/index.js` });
function discover(names = [descriptor("healthy")]) {
  server.use(http.get("*/api/plugins", () => HttpResponse.json({ plugins: names })));
}
function register(host: HostV1) {
  const h = host.react.createElement;
  host.slots.workAction({ id: "same", label: `Open ${host.plugin.name}`, render: ctx => h("div", null,
    h("p", null, ctx.project?.name ?? "No project"), h("button", { onClick: ctx.close }, "Done")) });
  host.slots.page({ path: "home", title: `${host.plugin.name} page`, nav: true, render: ctx => h("div", null,
    `${host.plugin.name}:${ctx.project?.id ?? "all"}:${ctx.subpath}`,
    h("button", { onClick: () => host.navigate({ to: "plugin", path: "home/next" }) }, "Next")) });
  host.slots.page({ path: "private", title: "Hidden page", render: () => "Private content" });
}
beforeEach(() => {
  fixtures.log.mockReset(); fixtures.importModule.mockReset();
  fixtures.afterPaint.mockReset().mockResolvedValue(undefined);
  fixtures.importModule.mockResolvedValue({ register });
});

test("shell paints before discovery; actions receive current scope and close restores focus without losing Work controls", async () => {
  discover();
  let paint!: () => void;
  fixtures.afterPaint.mockImplementation(() => new Promise<void>(resolve => { paint = resolve; }));
  renderApp("/work");
  await screen.findByRole("heading", { name: "Work" });
  expect(fixtures.importModule).not.toHaveBeenCalled();
  await act(async () => paint());
  let opener = await screen.findByRole("button", { name: "Open healthy" });
  await userEvent.click(opener);
  expect(screen.getByRole("dialog")).toHaveTextContent("No project");
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Done" }));
  expect(opener).toHaveFocus();
  const picker = screen.getByRole("combobox", { name: "Scope" });
  await userEvent.selectOptions(picker, "project:00000000-0000-0000-0000-000000000001");
  opener = await screen.findByRole("button", { name: "Open healthy" });
  await userEvent.click(opener);
  expect(screen.getByRole("dialog")).toHaveTextContent("Contract fixture");
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(opener).toHaveFocus();
  await userEvent.selectOptions(picker, "all");
  opener = await screen.findByRole("button", { name: "Open healthy" });
  await userEvent.click(opener);
  expect(screen.getByRole("dialog")).toHaveTextContent("No project");
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Done" }));
  expect(screen.getByRole("button", { name: "Create task" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Gantt" })).toBeInTheDocument();
  expect(screen.getByRole("searchbox", { name: "Search tasks" })).toBeInTheDocument();
  expect(fixtures.importModule).toHaveBeenCalledOnce();
});

test.each(["", "/aq"])("nested pages, navigation and refresh are plugin scoped under '%s'", async base => {
  discover([descriptor("healthy"), descriptor("peer")]);
  const { router, unmount } = renderApp(`${base}/plugins/healthy/home/nested/item?scope=project:alpha`, base || "/");
  expect(await screen.findByText("healthy:alpha:nested/item")).toBeInTheDocument();
  const rail = screen.getByRole("navigation", { name: "Primary" });
  expect(within(rail).queryByRole("link", { name: "Hidden page" })).toBeNull();
  expect(within(rail).getByRole("link", { name: "peer page" })).toHaveAttribute("href", `${base}/plugins/peer/home?scope=project%3Aalpha`);
  await userEvent.click(within(rail).getByRole("link", { name: "peer page" }));
  expect(await screen.findByText("peer:alpha:")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("peer:all:next")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(`${base}/plugins/peer/home/next`);
  unmount();
  renderApp(`${base}/plugins/peer/home/next`, base || "/");
  expect(await screen.findByText("peer:all:next")).toBeInTheDocument();
});

test("one dismissible upgrade notice survives navigation without duplicates; old servers stay clean", async () => {
  discover([descriptor("future", 2), descriptor("future", 2), descriptor("healthy")]);
  const { router, unmount } = renderApp("/work");
  expect(await screen.findByText("Plugin future needs a newer AQ.")).toBeInTheDocument();
  expect(screen.getAllByText("Plugin future needs a newer AQ.")).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Dismiss plugin future notice" }));
  await act(async () => { await router.navigate("/overview"); await router.navigate("/work"); });
  expect(screen.queryByText("Plugin future needs a newer AQ.")).toBeNull();
  expect(fixtures.importModule).toHaveBeenCalledOnce();
  unmount(); server.resetHandlers(); fixtures.importModule.mockClear();
  renderApp("/work");
  await screen.findByRole("heading", { name: "Work" });
  await waitFor(() => expect(fixtures.afterPaint).toHaveBeenCalledTimes(2));
  expect(screen.queryByText(/Plugin .*could not/)).toBeNull();
  expect(fixtures.importModule).not.toHaveBeenCalled();
});

test.each(["import", "register", "action", "page"])("%s failures leave one named notice, healthy peer and shell usable", async failure => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  discover([descriptor("broken"), descriptor("healthy")]);
  fixtures.importModule.mockImplementation(async (url: string) => {
    if (!url.includes("/broken/")) return { register };
    if (failure === "import") throw new Error("Fixture import failure");
    return { register(host: HostV1) {
      register(host);
      if (failure === "register") throw new Error("Fixture register failure");
      const broken = () => { throw new Error("Fixture render failure"); };
      if (failure === "action") host.slots.workAction({ id: "broken", label: "Break action", render: broken });
      if (failure === "page") host.slots.page({ path: "broken", title: "Break page", render: broken });
    } };
  });
  const { router } = renderApp("/work");
  await screen.findByRole("button", { name: "Open healthy" });
  if (failure === "action") await userEvent.click(await screen.findByRole("button", { name: "Break action" }));
  if (failure === "page") await act(async () => { await router.navigate("/plugins/broken/broken"); });
  expect(await screen.findByText(new RegExp("Plugin broken could not"))).toBeInTheDocument();
  expect(screen.getAllByText(/Plugin broken could not/)).toHaveLength(1);
  expect(fixtures.log).toHaveBeenCalledTimes(1);
  const rail = screen.getByRole("navigation", { name: "Primary" });
  await userEvent.click(within(rail).getByRole("link", { name: "healthy page" }));
  expect(await screen.findByText("healthy:all:")).toBeInTheDocument();
  await userEvent.click(within(rail).getByRole("link", { name: "Work" }));
  await userEvent.click(await screen.findByRole("button", { name: "Open healthy" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("No project");
});
