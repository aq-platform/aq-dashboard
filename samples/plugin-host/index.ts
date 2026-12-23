import type { HostV1, CommandResult, RequestResult, HostRoute } from "@aq/plugin-host";
import type { LucideIcon } from "lucide-react";

// A real plugin supplies a glyph without bundling React. All rendering uses host.react.
declare const glyph: LucideIcon;
export function register(host: HostV1) {
  const { createElement: h } = host.react;
  const { ActionButton, Panel, PageHeader, Toolbar, DetailList, QueryStatus, Icon, CountLabel } = host.ui;
  host.slots.workAction({ id: "lookup", label: "Look up", render: ctx =>
    h(Panel, { title: ctx.project?.name ?? "Select a project" },
      h(ActionButton, { onClick: ctx.close }, "Close"),
      h(Icon, { icon: glyph, size: 16 })) });
  host.slots.page({ path: "home", title: "Example", nav: true, render: ctx =>
    h(Panel, { title: ctx.subpath }, h(PageHeader, { title: "Example" }),
      h(Toolbar, null, h(CountLabel, { total: { value: 1, accuracy: "exact" } })),
      h(DetailList, null, h("dt", null, "Project"), h("dd", null, ctx.project?.name)),
      h(QueryStatus, { status: "pending", error: null, label: "lookup", onRetry() {} })) });
  const routes: HostRoute[] = [{ to: "work", label: "example", q: "search" },
    { to: "task", projectId: "project", taskId: "task" },
    { to: "knowledge", projectId: "project", nodeId: "node" }, { to: "plugin", path: "home/deep" }];
  routes.forEach(route => host.navigate(route));
  // @ts-expect-error Icon requires an actual lucide icon component.
  h(Icon, { icon: "search" });
  // @ts-expect-error Panel requires its existing title prop.
  h(Panel, {});
}
export async function lookup(host: HostV1): Promise<string> {
  const result: CommandResult<{ title: string }> = await host.commands.call("ext.example.lookup", {}, { idempotencyKey: "lookup" });
  switch (result.kind) {
    case "outcome": return result.outcome === "refused" ? "Refused" : result.output.title;
    case "unknown": return "Outcome unknown";
    case "error": return `${result.status}: ${result.message}`;
  }
}
export async function read(host: HostV1) {
  const result: RequestResult<{ title: string }> = await host.request("GET", "/api/example");
  return result.ok ? result.body.title : result.status;
}
