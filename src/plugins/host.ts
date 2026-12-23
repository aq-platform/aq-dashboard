import * as react from "react";
import { ActionButton, Panel, Toolbar, DetailList } from "../components/layout/Workspace";
import { PageHeader } from "../components/layout/PageHeader";
import { QueryStatus } from "../components/QueryStatus/QueryStatus";
import { Icon } from "../components/icons";
import { CountLabel } from "../components/QueryStatus/CountLabel";
import type { CommandResult, HostRoute, HostV1, WorkActionContext } from "./hostApi";

export interface HostDependencies {
  project(): WorkActionContext["project"];
  navigate(path: string): void;
  /** Deployment path, e.g. /aq. Navigation receives this prefix too. */
  base?: string;
  fetch?: typeof fetch;
}
export function localPath(path: string): string {
  if (/^[a-z][a-z\d+.-]*:|^\/\/|[\\]/i.test(path) || path.split(/[/?#]/).includes("..")) {
    throw new Error("Expected a local dashboard path");
  }
  return path.replace(/^\/+/, "");
}
export function routePath(plugin: string, route: HostRoute): string {
  const params = new URLSearchParams();
  if (route.to !== "plugin" && route.projectId !== undefined) params.set("scope", `project:${route.projectId}`);
  let path: string;
  switch (route.to) {
    case "work":
      path = "/work";
      if (route.label !== undefined) params.set("label", route.label);
      if (route.q !== undefined) params.set("q", route.q);
      break;
    case "task": path = `/work/${encodeURIComponent(route.taskId)}`; break;
    case "knowledge": path = `/knowledge/${encodeURIComponent(route.nodeId)}`; break;
    case "plugin": path = `/plugins/${encodeURIComponent(plugin)}/${localPath(route.path)}`; break;
  }
  return path + (params.size ? `?${params}` : "");
}
export function createHost(plugin: HostV1["plugin"], slots: HostV1["slots"], deps: HostDependencies): HostV1 {
  const base = (deps.base ?? "").replace(/\/$/, "");
  const request: HostV1["request"] = async <T,>(method: Parameters<HostV1["request"]>[0], path: string, body?: unknown) => {
    try {
      const headers = new Headers({ Accept: "application/json" });
      if (method !== "GET") headers.set("X-AQ-Request", "1");
      if (body !== undefined) headers.set("Content-Type", "application/json");
      const response = await (deps.fetch ?? fetch)(`${base}/${localPath(path)}`, {
        method, credentials: "same-origin", headers,
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      const payload: unknown = await response.json().catch(() => undefined);
      return response.ok ? { ok: true, status: response.status, body: payload as T }
        : { ok: false, status: response.status, body: payload };
    } catch (error) {
      return { ok: false, status: 0, body: error instanceof Error ? error.message : "Could not reach AQ" };
    }
  };
  const unknownAttempts = new Map<string, number>();
  return {
    apiVersion: 1, plugin, react,
    ui: { ActionButton, Panel, PageHeader, Toolbar, DetailList, QueryStatus, Icon, CountLabel },
    slots, request,
    navigate: route => deps.navigate(base + routePath(plugin.name, route)),
    commands: {
      async call<T>(command: string, input: unknown, opts?: { projectId?: string; idempotencyKey?: string }): Promise<CommandResult<T>> {
        const projectId = opts?.projectId ?? deps.project()?.id;
        if (!projectId) return { kind: "error", status: 400, message: "Select a project first" };
        const key = opts?.idempotencyKey ?? crypto.randomUUID();
        const replay = JSON.stringify([projectId, command, key]);
        const attempts = unknownAttempts.get(replay);
        if (attempts !== undefined) {
          if (attempts >= 1) return { kind: "error", status: 400, message: "Unknown outcome already retried once" };
          unknownAttempts.set(replay, attempts + 1);
        }
        const result = await request<{ outcome: string; output: T }>("POST",
          `/api/plugins/${encodeURIComponent(plugin.name)}/commands/${encodeURIComponent(command)}`,
          { project_id: projectId, idempotency_key: key, input });
        if (result.ok && result.status === 200 && result.body && typeof result.body.outcome === "string" && "output" in result.body) {
          return { kind: "outcome", outcome: result.body.outcome, output: result.body.output };
        }
        if (!result.ok && result.status === 503 && result.body && typeof result.body === "object" &&
          "error" in result.body && result.body.error === "plugin_outcome_unknown") {
          if (attempts === undefined) unknownAttempts.set(replay, 0);
          return { kind: "unknown" };
        }
        return { kind: "error", status: result.status, message: typeof result.body === "string" ? result.body : `AQ responded ${result.status}` };
      },
    },
  };
}
