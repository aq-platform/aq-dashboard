import * as React from "react";
import { describe, expect, test, vi } from "vitest";
import { createHost, routePath } from "./host";
import type { HostV1, WorkActionContext } from "./hostApi";
import { ActionButton, Panel, Toolbar, DetailList } from "../components/layout/Workspace";
import { PageHeader } from "../components/layout/PageHeader";
import { QueryStatus } from "../components/QueryStatus/QueryStatus";
import { CountLabel } from "../components/QueryStatus/CountLabel";
import { Icon } from "../components/icons";

function fixture() {
  let project: WorkActionContext["project"] = { id: "current", name: "Current" };
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ outcome: "ok", output: { value: 1 } }));
  const navigate = vi.fn();
  const host = createHost({ name: "example", version: "1" }, { workAction: vi.fn(), page: vi.fn() }, {
    project: () => project, base: "/aq/", fetch: fetcher, navigate,
  });
  return { host, fetcher, navigate, project: (value: typeof project) => { project = value; } };
}
test("exposes host React and all eight real house components", () => {
  const { host } = fixture();
  expect(host.react).toBe(React);
  expect(host.ui).toEqual({ ActionButton, Panel, PageHeader, Toolbar, DetailList, QueryStatus, CountLabel, Icon });
});
test("commands use live or explicit project, fresh UUIDs and supplied keys", async () => {
  const f = fixture();
  await f.host.commands.call("ext.example.lookup", { a: 1 });
  f.project({ id: "changed", name: "Changed" });
  await f.host.commands.call("ext.example.lookup", {});
  await f.host.commands.call("ext.example.lookup", {}, { projectId: "explicit", idempotencyKey: "replay" });
  const bodies = f.fetcher.mock.calls.map(([, init]) => JSON.parse(init!.body as string));
  expect(bodies.map(b => b.project_id)).toEqual(["current", "changed", "explicit"]);
  expect(bodies[0].idempotency_key).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
  expect(bodies[0].idempotency_key).not.toBe(bodies[1].idempotency_key);
  expect(bodies[2].idempotency_key).toBe("replay");
  expect(f.fetcher.mock.calls[0]![0]).toBe("/aq/api/plugins/example/commands/ext.example.lookup");
  expect(f.fetcher.mock.calls[0]![1]).toMatchObject({ method: "POST", credentials: "same-origin" });
  expect(new Headers(f.fetcher.mock.calls[0]![1]!.headers).get("X-AQ-Request")).toBe("1");
  f.project(null);
  expect(await f.host.commands.call("ext.example.lookup", {})).toMatchObject({ kind: "error", status: 400 });
  expect(f.fetcher).toHaveBeenCalledTimes(3);
});
test("maps refused and unknown; permits one explicit retry with identical body/key", async () => {
  const f = fixture();
  f.fetcher.mockResolvedValueOnce(Response.json({ outcome: "refused", output: { reason: "plugin_unavailable" } }));
  expect(await f.host.commands.call("ext.example.lookup", {})).toEqual({ kind: "outcome", outcome: "refused", output: { reason: "plugin_unavailable" } });
  f.fetcher.mockImplementation(async () => Response.json({ error: "plugin_outcome_unknown" }, { status: 503 }));
  const opts = { idempotencyKey: "same" };
  expect(await f.host.commands.call("ext.example.lookup", {}, opts)).toEqual({ kind: "unknown" });
  expect(f.fetcher).toHaveBeenCalledTimes(2); // no automatic retry
  expect(await f.host.commands.call("ext.example.lookup", {}, opts)).toEqual({ kind: "unknown" });
  expect(f.fetcher.mock.calls[1]![1]!.body).toBe(f.fetcher.mock.calls[2]![1]!.body);
  expect(await f.host.commands.call("ext.example.lookup", {}, opts)).toMatchObject({ kind: "error", status: 400 });
  expect(f.fetcher).toHaveBeenCalledTimes(3);
});
test.each([400, 403, 404, 500, 503])("maps HTTP %i failures without retry", async status => {
  const f = fixture();
  f.fetcher.mockResolvedValue(Response.json({ error: "other" }, { status }));
  expect(await f.host.commands.call("ext.example.lookup", {})).toMatchObject({ kind: "error", status });
  expect(f.fetcher).toHaveBeenCalledTimes(1);
});
test("maps network failure and malformed success", async () => {
  const f = fixture();
  f.fetcher.mockRejectedValueOnce(new Error("offline"));
  expect(await f.host.commands.call("ext.example.lookup", {})).toMatchObject({ kind: "error", status: 0 });
  f.fetcher.mockResolvedValueOnce(Response.json({}));
  expect(await f.host.commands.call("ext.example.lookup", {})).toMatchObject({ kind: "error", status: 200 });
});
describe("human request transport", () => {
  test.each(["GET", "POST", "PATCH", "PUT", "DELETE"] as const)("%s prefixes base and sends session/mutation headers", async method => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(Response.json({ data: 1 }, { status: 201 }));
    expect(await f.host.request(method, "/api/human", method === "GET" ? undefined : { data: 2 }))
      .toEqual({ ok: true, status: 201, body: { data: 1 } });
    const [url, init] = f.fetcher.mock.calls[0]!;
    expect(url).toBe("/aq/api/human");
    expect(init).toMatchObject({ method, credentials: "same-origin" });
    expect(new Headers(init!.headers).get("X-AQ-Request")).toBe(method === "GET" ? null : "1");
    expect(init!.body).toBe(method === "GET" ? undefined : '{"data":2}');
    f.fetcher.mockResolvedValueOnce(Response.json({ error: "denied" }, { status: 403 }));
    expect(await f.host.request(method, "api/human")).toEqual({ ok: false, status: 403, body: { error: "denied" } });
  });
});
test("all navigation variants match dashboard routes with encoded scope/IDs", () => {
  const f = fixture();
  const cases: [Parameters<HostV1["navigate"]>[0], string][] = [
    [{ to: "work" }, "/work"],
    [{ to: "work", projectId: "p", label: "a&b", q: "hello world" }, "/work?scope=project%3Ap&label=a%26b&q=hello+world"],
    [{ to: "task", projectId: "p", taskId: "a/b" }, "/work/a%2Fb?scope=project%3Ap"],
    [{ to: "knowledge", projectId: "p", nodeId: "a/b" }, "/knowledge/a%2Fb?scope=project%3Ap"],
    [{ to: "plugin", path: "nested/page?q=hello" }, "/plugins/example/nested/page?q=hello"],
  ];
  for (const [route, expected] of cases) {
    expect(routePath("example", route)).toBe(expected);
    f.host.navigate(route);
    expect(f.navigate).toHaveBeenLastCalledWith(`/aq${expected}`);
  }
});
test("explicit projects work with no selection; request supports empty base, 204 and network failures", async () => {
  const f = fixture();
  f.project(null);
  expect(await f.host.commands.call("ext.example.lookup", {}, { projectId: "explicit" })).toMatchObject({ kind: "outcome" });
  const host = createHost({ name: "example", version: "1" }, { workAction() {}, page() {} }, {
    project: () => null, navigate() {}, fetch: f.fetcher,
  });
  f.fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await host.request("DELETE", "/api/item")).toEqual({ ok: true, status: 204, body: undefined });
  expect(f.fetcher).toHaveBeenLastCalledWith("/api/item", expect.objectContaining({ method: "DELETE", credentials: "same-origin" }));
  f.fetcher.mockRejectedValueOnce(new Error("offline"));
  expect(await host.request("GET", "/api/item")).toEqual({ ok: false, status: 0, body: "offline" });
});
