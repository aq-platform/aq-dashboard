import { StrictMode } from "react";
import { act, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { PluginRuntime, afterFirstPaint, type PluginDescriptor, type RuntimeDependencies } from "./runtime";
import { PluginLoader, PluginRender, usePlugins } from "./containment";
import type { HostV1 } from "./hostApi";
const descriptor = (name: string, host_api = 1): PluginDescriptor => ({ name, version: "1", host_api,
  entry: `/aq/plugin-assets/${name}/index.js`, commands: [] });
const action = { id: "add", label: "Add", render: () => "healthy action" };
function fixture(plugins = [descriptor("healthy")]) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ plugins }));
  const register = vi.fn((host: HostV1) => {
    host.slots.workAction(action);
    host.slots.page({ path: "home", title: "Home", nav: true, render: () => "healthy page" });
  });
  const importModule = vi.fn<NonNullable<RuntimeDependencies["importModule"]>>(async () => ({ register }));
  const afterPaint = vi.fn(async () => {});
  const log = vi.fn();
  const runtime = new PluginRuntime({ project: () => null, navigate() {}, base: "/aq", origin: "http://localhost", fetch: fetcher, importModule, afterPaint, log });
  return { runtime, fetcher, register, importModule, afterPaint, log };
}
function Notices({ runtime }: { runtime: PluginRuntime }) {
  const snapshot = usePlugins(runtime);
  return <>{snapshot.notices.map(notice => <p key={notice.name} role="alert">{notice.message}</p>)}</>;
}
test("default scheduler waits through two animation frames", async () => {
  const frames: FrameRequestCallback[] = [];
  const spy = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(cb => { frames.push(cb); return frames.length; });
  try {
    const done = vi.fn();
    const promise = afterFirstPaint().then(done);
    expect(done).not.toHaveBeenCalled();
    frames[0]!(0);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    frames[1]!(1);
    await promise;
    expect(done).toHaveBeenCalledOnce();
  } finally { spy.mockRestore(); }
});
test("load starts after paint, collects both slots and deduplicates StrictMode/rerender/remount", async () => {
  const f = fixture();
  let paint!: () => void;
  f.afterPaint.mockImplementation(() => new Promise(resolve => { paint = resolve; }));
  const mounted = render(<StrictMode><PluginLoader runtime={f.runtime} /></StrictMode>);
  expect(f.fetcher).not.toHaveBeenCalled();
  await act(async () => { paint(); await f.runtime.start(); });
  const entry = f.runtime.getSnapshot().entries[0]!;
  expect(entry.workActions).toEqual([action]);
  expect(entry.pages[0]).toMatchObject({ path: "home", title: "Home", nav: true });
  expect(f.importModule).toHaveBeenCalledWith("http://localhost/aq/plugin-assets/healthy/index.js");
  mounted.rerender(<StrictMode><PluginLoader runtime={f.runtime} /></StrictMode>);
  mounted.unmount();
  render(<PluginLoader runtime={f.runtime} />);
  await f.runtime.start();
  expect(f.register).toHaveBeenCalledOnce();
  expect(f.fetcher).toHaveBeenCalledOnce();
});
test("old server 404 is empty", async () => {
  const f = fixture();
  f.fetcher.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await f.runtime.start();
  expect(f.runtime.getSnapshot()).toEqual({ entries: [], notices: [] });
  expect(f.importModule).not.toHaveBeenCalled();
});
test("unsupported versions never import, and notices dismiss without returning", async () => {
  const f = fixture([descriptor("future", 2), descriptor("healthy"), descriptor("future", 2)]);
  await f.runtime.start();
  expect(f.importModule).toHaveBeenCalledOnce();
  expect(f.runtime.getSnapshot().notices).toEqual([{ name: "future", message: "Plugin future needs a newer AQ." }]);
  f.runtime.dismissNotice("future");
  await f.runtime.start();
  expect(f.runtime.getSnapshot().notices).toEqual([]);
});
test("failed import, throwing and partial register stay isolated and log once by name", async () => {
  const f = fixture([descriptor("import"), descriptor("throw"), descriptor("partial"), descriptor("healthy")]);
  f.importModule.mockImplementation(async url => {
    if (url.includes("/import/")) throw new Error("import broke");
    if (url.includes("/throw/")) return { register() { throw new Error("register broke"); } };
    if (url.includes("/partial/")) return { register(host) { host.slots.workAction(action); throw new Error("partial"); } };
    return { register: f.register };
  });
  await f.runtime.start();
  expect(f.runtime.getSnapshot().entries.map(e => e.plugin.name)).toEqual(["healthy"]);
  expect(f.runtime.getSnapshot().notices.map(n => n.name).sort()).toEqual(["import", "partial", "throw"]);
  expect(f.log).toHaveBeenCalledTimes(3);
  f.runtime.fail("partial", new Error("again"));
  expect(f.log).toHaveBeenCalledTimes(3);
});
test("cross-origin modules are not imported", async () => {
  const plugin = { ...descriptor("remote"), entry: "https://elsewhere.invalid/index.js" };
  const f = fixture([plugin]);
  await f.runtime.start();
  expect(f.importModule).not.toHaveBeenCalled();
  expect(f.runtime.getSnapshot().notices[0]?.name).toBe("remote");
});
test.each(["action callback", "page callback", "React descendant"])("contains throwing %s across rerender and repeated mount", async kind => {
  const f = fixture([descriptor("broken"), descriptor("healthy")]);
  await f.runtime.start();
  const context = { project: null, close() {}, subpath: "deep" };
  function Broken(): never { throw new Error("render broke"); }
  const renderBroken = () => { if (kind === "React descendant") return <Broken />; throw new Error(kind); };
  const healthy = f.runtime.getSnapshot().entries.find(e => e.plugin.name === "healthy")!;
  const tree = <><Notices runtime={f.runtime} />
    <PluginRender runtime={f.runtime} name="broken" render={renderBroken} context={context} />
    <PluginRender runtime={f.runtime} name="healthy" render={healthy.workActions[0]!.render} context={context} />
    <PluginRender runtime={f.runtime} name="healthy" render={healthy.pages[0]!.render} context={context} /></>;
  const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const mounted = render(tree);
    expect(screen.getByRole("alert")).toHaveTextContent("Plugin broken");
    expect(document.body).toHaveTextContent("healthy action");
    expect(document.body).toHaveTextContent("healthy page");
    mounted.rerender(tree);
    mounted.unmount();
    render(tree);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(f.log).toHaveBeenCalledTimes(1);
  } finally { consoleSpy.mockRestore(); }
});
test("slot contexts update without registration and preserve close/subpath", async () => {
  const f = fixture();
  await f.runtime.start();
  const close = vi.fn();
  const actionRender = vi.fn((ctx: { project: { id: string; name: string } | null; close(): void }) =>
    <button onClick={ctx.close}>{ctx.project?.name ?? "No project"}</button>);
  const pageRender = vi.fn((ctx: { project: { id: string; name: string } | null; subpath: string }) =>
    <span>{ctx.subpath}</span>);
  const tree = (project: { id: string; name: string } | null) => <>
    <PluginRender runtime={f.runtime} name="healthy" render={actionRender} context={{ project, close }} />
    <PluginRender runtime={f.runtime} name="healthy" render={pageRender} context={{ project, subpath: "nested/item" }} /></>;
  const mounted = render(tree(null));
  expect(screen.getByRole("button")).toHaveTextContent("No project");
  mounted.rerender(tree({ id: "p", name: "Current project" }));
  expect(screen.getByRole("button")).toHaveTextContent("Current project");
  act(() => screen.getByRole("button").click());
  expect(close).toHaveBeenCalledOnce();
  expect(pageRender).toHaveBeenLastCalledWith({ project: { id: "p", name: "Current project" }, subpath: "nested/item" });
  expect(f.register).toHaveBeenCalledOnce();
});
