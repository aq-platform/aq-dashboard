import { apiGet, apiSend } from "./client";
import { boundedList, boundedUtf8, canonicalUuid, ContractError, isRecord, nullable } from "./adapters/contract";

export const CROSS_DEPENDENCIES = "tasks.cross_project_dependencies";
export type OtherTask = {
  project_id: string; project_name: string; enabled: boolean;
  task_id: string; title: string; task_state: "draft" | "active" | "completed" | "canceled";
};
export type Dependency = {
  edge_id: string; direction: "incoming" | "outgoing"; satisfied: boolean; other: OtherTask | null;
};
export type ProjectDependency = Dependency & { task_id: string };
export type Change = { action: "add"; blocker_project_id: string; blocker_id: string }
  | { action: "remove"; edge_id: string };
export type Operation = Change & { operation_id: string; expected_version: string };

function path(project: string, task?: string, cursor?: string | null) {
  const endpoint = task ? `/tasks/${encodeURIComponent(task)}` : "";
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return `/api/human/projects/${encodeURIComponent(project)}${endpoint}/cross-project-dependencies${query}`;
}

function version(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,19}$/.test(value);
}

function validEdge(item: unknown, project: string) {
  return isRecord(item) && canonicalUuid(item.edge_id) && typeof item.satisfied === "boolean"
    && (item.direction === "incoming" || item.direction === "outgoing")
    && nullable(item.other, other => isRecord(other) && canonicalUuid(other.project_id) && other.project_id !== project
      && boundedUtf8(other.project_name, 2048) && typeof other.enabled === "boolean"
      && canonicalUuid(other.task_id) && boundedUtf8(other.title, 2048)
      && typeof other.task_state === "string" && ["draft", "active", "completed", "canceled"].includes(other.task_state));
}

function page(value: unknown, project: string, task: boolean, cursor: string | null) {
  if (!isRecord(value) || !boundedList(value.items, 64, item => validEdge(item, project)
    && (task || (isRecord(item) && canonicalUuid(item.task_id)))) || !nullable(value.next_cursor, canonicalUuid)) {
    throw new ContractError("Invalid cross-project dependencies");
  }
  const items = value.items as Dependency[];
  if (new Set(items.map(item => item.edge_id)).size !== items.length ||
    (value.next_cursor && (value.next_cursor === cursor || value.next_cursor !== items.at(-1)?.edge_id))) {
    throw new ContractError("Invalid dependency page");
  }
  return { items, next_cursor: value.next_cursor };
}

export async function readTaskEdges(project: string, task: string, cursor: string | null, signal: AbortSignal) {
  const value = await apiGet<unknown>(path(project, task, cursor), signal);
  if (!isRecord(value) || value.task_id !== task || !version(value.version) || typeof value.can_add !== "boolean") {
    throw new ContractError("Invalid task dependency binding");
  }
  return { ...page(value, project, true, cursor), version: value.version, can_add: value.can_add };
}

/** A bounded scan per loaded project. A partial read is always labelled on the chart. */
export async function readProjectEdges(project: string, pages: number, signal: AbortSignal) {
  const items: ProjectDependency[] = [];
  let cursor: string | null = null;
  do {
    const value = await apiGet<unknown>(path(project, undefined, cursor), signal);
    if (!isRecord(value) || value.project_id !== project) throw new ContractError("Invalid project dependency binding");
    const result = page(value, project, false, cursor);
    items.push(...result.items as ProjectDependency[]);
    cursor = result.next_cursor;
  } while (cursor && --pages > 0);
  return { items, partial: !!cursor };
}

export async function writeDependency(project: string, task: string, body: Operation) {
  const value = await apiSend<unknown>("POST", path(project, task), body);
  if (!isRecord(value) || !canonicalUuid(value.edge_id) || !version(value.version)
    || (body.action === "remove" && value.edge_id !== body.edge_id)) {
    throw new ContractError("Unconfirmed dependency change");
  }
}
