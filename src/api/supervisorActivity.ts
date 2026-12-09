import { apiGet } from "./client";
import { ContractError, boundedList, boundedUtf8, isRecord, nullable, timestampMs } from "./adapters/contract";
import { supervisorId } from "./adapters/supervisor";

/**
 * supervisor-activity-1: the dashboard-read command `supervisor.activity`, served as
 * GET /api/supervisors/{conversation_id}/activity (aq-server protocol/dashboard-read/v1, PR #565, the successor of 54781b0c).
 * The response carries no terminal content, tool arguments or message text.
 */
export const SUPERVISOR_ACTIVITY_VERSION = "supervisor-activity-1";
export const ACTIVITIES = ["reading", "thinking", "running_tool", "working", "idle", "disconnected", "unknown"] as const;
export type Activity = typeof ACTIVITIES[number];
export type ActivityScope =
  | { kind: "global_supervisor"; conversation_id: string }
  | { kind: "project_supervisor"; conversation_id: string; project_id: string };
export type RecentAction = { command_name: string; at_ms: number; outcome: string };
export type SupervisorActivity = {
  api_version: typeof SUPERVISOR_ACTIVITY_VERSION;
  scope: ActivityScope;
  server_time_ms: number;
  session_instance_id: string | null;
  phase: string | null;
  /** A value outside the published enum is read as `unknown`, never as a live state. */
  activity: Activity;
  tool_name: string | null;
  observed_at_ms: number;
  fresh_until_ms: number;
  freshness: string;
  source: string;
  /** Newest first, at most 10. */
  recent_actions: RecentAction[];
};
/** The chat that asks: a project chat must get its own project's supervisor back. */
export type ActivityRequest = { conversationId: string; projectId: string | null };

const activities = new Set<unknown>(ACTIVITIES);
const label = (value: unknown) => boundedUtf8(value, 256);
const recentAction = (value: unknown) => isRecord(value) && label(value.command_name) && timestampMs(value.at_ms) && label(value.outcome);

function validScope(value: unknown, request: ActivityRequest): value is ActivityScope {
  if (!isRecord(value) || value.conversation_id !== request.conversationId) return false;
  return request.projectId === null
    ? value.kind === "global_supervisor"
    : value.kind === "project_supervisor" && value.project_id === request.projectId;
}

export function adaptSupervisorActivity(value: unknown, request: ActivityRequest): SupervisorActivity {
  if (!isRecord(value) || value.api_version !== SUPERVISOR_ACTIVITY_VERSION) throw new ContractError("Invalid supervisor activity version");
  if (!validScope(value.scope, request)) throw new ContractError("Supervisor activity is for another supervisor");
  const valid = timestampMs(value.server_time_ms) && timestampMs(value.observed_at_ms) && timestampMs(value.fresh_until_ms)
    && nullable(value.session_instance_id, label) && nullable(value.phase, label) && nullable(value.tool_name, label)
    && typeof value.activity === "string" && label(value.freshness) && label(value.source)
    && boundedList(value.recent_actions, 10, recentAction);
  if (!valid) throw new ContractError("Invalid supervisor activity");
  const activity = activities.has(value.activity) ? value.activity as Activity : "unknown";
  // Only published fields are kept, newest action first.
  const actions = (value.recent_actions as RecentAction[]).map(({ command_name, at_ms, outcome }) => ({ command_name, at_ms, outcome })).sort((a, b) => b.at_ms - a.at_ms);
  const wire = value as unknown as SupervisorActivity;
  return {
    api_version: SUPERVISOR_ACTIVITY_VERSION, scope: wire.scope, server_time_ms: wire.server_time_ms, session_instance_id: wire.session_instance_id,
    phase: wire.phase, activity, tool_name: activity === "running_tool" ? wire.tool_name : null, observed_at_ms: wire.observed_at_ms,
    fresh_until_ms: wire.fresh_until_ms, freshness: wire.freshness, source: wire.source, recent_actions: actions,
  };
}

export async function readSupervisorActivity(request: ActivityRequest, signal?: AbortSignal): Promise<SupervisorActivity> {
  if (!supervisorId(request.conversationId)) throw new ContractError("Invalid supervisor conversation");
  return adaptSupervisorActivity(await apiGet(`/api/supervisors/${encodeURIComponent(request.conversationId)}/activity`, signal), request);
}

export type Freshness = "fresh" | "stale" | "disconnected";
export type ActivityView = {
  state: "no_session" | Freshness;
  /** Fresh, not inferred and a known activity: the only case shown as a confident live state. */
  confident: boolean;
  label: string;
};
const LABELS: Record<Activity, string> = {
  reading: "Reading", thinking: "Thinking", running_tool: "Running tool", working: "Working",
  idle: "Idle", disconnected: "Disconnected", unknown: "Activity unknown",
};

/** Freshness follows both the server's verdict and fresh_until_ms against the server-anchored clock. */
export function describeActivity(value: SupervisorActivity, nowMs: number): ActivityView {
  if (value.session_instance_id === null) return { state: "no_session", confident: false, label: "No supervisor session" };
  const state: Freshness = value.activity === "disconnected" || value.freshness === "disconnected" ? "disconnected"
    : value.freshness === "fresh" && nowMs <= value.fresh_until_ms ? "fresh" : "stale";
  if (state === "disconnected") return { state, confident: false, label: "Disconnected" };
  const inferred = value.source === "inferred" && value.activity !== "unknown";
  const confident = state === "fresh" && !inferred && value.activity !== "unknown";
  const name = inferred ? LABELS[value.activity].toLowerCase() : LABELS[value.activity];
  const base = value.activity === "running_tool" && value.tool_name ? `${name} ${value.tool_name}` : name;
  const qualified = inferred ? `Probably ${base} (inferred)` : base;
  return { state, confident, label: state === "stale" ? `Last seen: ${qualified}` : qualified };
}
