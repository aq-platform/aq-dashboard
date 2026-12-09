import example from "../../contracts/live/supervisor-activity/activity.example.json";
import { ContractError } from "./adapters/contract";
import { ACTIVITIES, adaptSupervisorActivity, describeActivity, type SupervisorActivity } from "./supervisorActivity";

const GLOBAL = "00000000-0000-4000-8000-000000000001", PROJECT_CHAT = "00000000-0000-4000-8000-000000000099";
const PROJECT = "a22afccc-d61a-5f77-aef8-9fd73311c68a", OTHER_PROJECT = "c8fb7af5-0000-4000-8000-000000000001";
const NOW = 1_800_000_000_000;
function activityWire(overrides: Record<string, unknown> = {}) {
  return {
    api_version: "supervisor-activity-1", scope: { kind: "global_supervisor", conversation_id: GLOBAL }, server_time_ms: NOW,
    session_instance_id: "68e46bb3-0000-4000-8000-000000000001", phase: "running", activity: "working", tool_name: null,
    observed_at_ms: NOW - 2000, fresh_until_ms: NOW + 10_000, freshness: "fresh", source: "native_event",
    recent_actions: [{ command_name: "task.list", at_ms: NOW - 2000, outcome: "ok" }], ...overrides,
  };
}
const global = { conversationId: GLOBAL, projectId: null };
const adapt = (overrides: Record<string, unknown> = {}) => adaptSupervisorActivity(activityWire(overrides), global);

test("adapts the published global and project reads", () => {
  expect(adapt()).toMatchObject({ activity: "working", phase: "running", recent_actions: [{ command_name: "task.list", outcome: "ok" }] });
  const scope = { kind: "project_supervisor", conversation_id: PROJECT_CHAT, project_id: PROJECT };
  expect(adaptSupervisorActivity(activityWire({ scope }), { conversationId: PROJECT_CHAT, projectId: PROJECT }).scope).toEqual(scope);
});

test("refuses another version, another conversation, a global read in a project chat and another project's supervisor", () => {
  expect(() => adapt({ api_version: "supervisor-activity-2" })).toThrow(ContractError);
  expect(() => adapt({ scope: { kind: "global_supervisor", conversation_id: PROJECT_CHAT } })).toThrow(ContractError);
  const project = { conversationId: PROJECT_CHAT, projectId: PROJECT };
  expect(() => adaptSupervisorActivity(activityWire({ scope: { kind: "global_supervisor", conversation_id: PROJECT_CHAT } }), project)).toThrow(ContractError);
  expect(() => adaptSupervisorActivity(activityWire({ scope: { kind: "project_supervisor", conversation_id: PROJECT_CHAT, project_id: OTHER_PROJECT } }), project)).toThrow(ContractError);
});

test("refuses malformed or unbounded fields", () => {
  expect(() => adapt({ observed_at_ms: "soon" })).toThrow(ContractError);
  expect(() => adapt({ recent_actions: Array.from({ length: 11 }, (_, i) => ({ command_name: "task.list", at_ms: NOW - i, outcome: "ok" })) })).toThrow(ContractError);
  expect(() => adapt({ recent_actions: [{ command_name: "task.list", at_ms: NOW, outcome: "ok", args: "x" }] })).not.toThrow();
  expect(() => adapt({ freshness: null })).toThrow(ContractError);
});

test("an unpublished activity reads as unknown and tool_name is kept only while running a tool", () => {
  expect(adapt({ activity: "dreaming" }).activity).toBe("unknown");
  expect(adapt({ activity: "working", tool_name: "shell" }).tool_name).toBeNull();
  expect(adapt({ activity: "running_tool", tool_name: "shell" }).tool_name).toBe("shell");
});

test("recent actions are newest first", () => {
  const actions = [{ command_name: "a", at_ms: NOW - 9000, outcome: "ok" }, { command_name: "b", at_ms: NOW - 1000, outcome: "error" }];
  expect(adapt({ recent_actions: actions }).recent_actions.map(action => action.command_name)).toEqual(["b", "a"]);
});

const view = (overrides: Record<string, unknown>, now = NOW) => describeActivity(adapt(overrides), now);
test.each([
  ["reading", "Reading"], ["thinking", "Thinking"], ["running_tool", "Running tool shell"], ["working", "Working"], ["idle", "Idle"],
] as const)("a fresh observed %s is a confident live state", (activity, label) => {
  expect(view({ activity, tool_name: "shell" })).toEqual({ state: "fresh", confident: true, label });
});

test("unknown, inferred and disconnected are never confident", () => {
  expect(view({ activity: "unknown" })).toEqual({ state: "fresh", confident: false, label: "Activity unknown" });
  expect(view({ activity: "working", source: "inferred" })).toEqual({ state: "fresh", confident: false, label: "Probably working (inferred)" });
  expect(view({ activity: "running_tool", tool_name: "shell", source: "inferred" }).label).toBe("Probably running tool shell (inferred)");
  expect(view({ activity: "disconnected" })).toEqual({ state: "disconnected", confident: false, label: "Disconnected" });
  expect(view({ activity: "working", freshness: "disconnected" }).state).toBe("disconnected");
  expect(ACTIVITIES).toHaveLength(7);
});

test("stale by the server's verdict or once the clock passes fresh_until_ms", () => {
  expect(view({ freshness: "stale" })).toEqual({ state: "stale", confident: false, label: "Last seen: Working" });
  expect(view({}, NOW + 10_000).state).toBe("fresh");
  expect(view({}, NOW + 10_001)).toEqual({ state: "stale", confident: false, label: "Last seen: Working" });
});

test("a null session is the no-session state", () => {
  expect(view({ session_instance_id: null, activity: "unknown" })).toEqual({ state: "no_session", confident: false, label: "No supervisor session" });
});

test("keeps only published fields", () => {
  const value: SupervisorActivity = adapt({ terminal: "x", recent_actions: [{ command_name: "task.list", at_ms: NOW, outcome: "ok", args: "x" }] });
  expect(value).not.toHaveProperty("terminal");
  expect(value.recent_actions[0]).toEqual({ command_name: "task.list", at_ms: NOW, outcome: "ok" });
});

test("adapts the checked-in contract example for its own project chat", () => {
  const request = { conversationId: example.scope.conversation_id, projectId: example.scope.project_id };
  expect(describeActivity(adaptSupervisorActivity(example, request), example.server_time_ms)).toEqual({ state: "fresh", confident: false, label: "Probably working (inferred)" });
});
