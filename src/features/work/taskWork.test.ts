import heldLive from "../../test/fixtures/live-held-task-work.json";
import task from "../../../contracts/live/human-graph/examples/task.json";
import comments from "../../../contracts/live/human-graph/examples/comments.json";
import workExample from "../../../contracts/live/human-graph/examples/work.json";
import historyExample from "../../../contracts/live/human-graph/examples/history.json";
import commentAdd from "../../../contracts/live/dashboard-actions/fixtures/request-task-comment-add.json";
import commentEdit from "../../../contracts/live/dashboard-actions/fixtures/request-task-comment-edit.json";
import commentDelete from "../../../contracts/live/dashboard-actions/fixtures/request-task-comment-delete.json";
import { adaptGraphNeighborhood, adaptGraphPage } from "../../api/adapters/humanGraph";
import { adaptTaskComments, adaptTaskHistory, adaptTaskSummary, adaptTaskWork, commentProblem } from "./taskWork";
import { holdEvidence } from "./inspector/taskStatusLabels";
import { freezeComment } from "./inspector/commentActions";
import { listStatus, runningTask } from "./labels";
import { filteredRows } from "./useTaskWorkspaceModel";
import { taskHoldStatus } from "./inspector/taskHoldStatus";
import type { TaskWork } from "./taskWork";

const project = task.project.id, id = task.data.id;
const env = (data: unknown) => ({ ...task, data });
const uuid = (n: number) => `00000000-0000-0000-0000-${n.toString(16).padStart(12, "0")}`;
const readAt = Date.parse(workExample.observed_at);
const holdStatus = (work: TaskWork) => taskHoldStatus(work, "finished", readAt, readAt, false)?.status.label;

test("neighborhood keeps parent, omitted counts and expansion (item 6), and still reads an older server", () => {
  const base = { root_id: id, nodes: [task.data], edges: [], truncated: true };
  const omitted = { tasks: "12", tasks_by_state: { draft: "9", active: "3", completed: "0", canceled: "0", unknown: "0" }, other_nodes: "1", edges: "14", exact: false };
  const parent = { id: uuid(9), kind: "task", title: "Epic", task_state: "active", edge_id: uuid(10) };
  const g = adaptGraphNeighborhood(env({ ...base, parent, omitted, expansion: { limit: "63" } }), project, id).data;
  expect(g.parent).toEqual(parent); expect(g.omitted).toEqual(omitted); expect(g.expansion).toEqual({ limit: "63" });
  const old = adaptGraphNeighborhood(env(base), project, id).data;
  expect([old.parent, old.omitted, old.expansion]).toEqual([null, null, null]);
  expect(() => adaptGraphNeighborhood(env({ ...base, omitted: { ...omitted, tasks: "-1" } }), project, id)).toThrow();
  expect(() => adaptGraphNeighborhood(env({ ...base, parent: { ...parent, edge_id: "x" } }), project, id)).toThrow();
});

test("list pages keep executions so a held task reads running (item 16)", () => {
  const execution = { task_id: id, attempt_id: uuid(20), session_id: uuid(21), status: "running" };
  const page = adaptGraphPage(env({ items: [task.data], next_cursor: null, executions: [execution] }), project, "task").data;
  expect(page.executions).toEqual([execution]);
  expect(adaptGraphPage(env({ items: [task.data], next_cursor: null }), project, "task").data.executions).toEqual([]);
  for (const state of ["ready", "running", "waiting", "held"] as const) {
    expect(listStatus({ task_state: "active", state }, "finished", "held")).toBe(state);
  }
  expect(listStatus({ task_state: "active" }, true)).toBe("unknown");
  expect(listStatus({ task_state: "completed" })).toBe("completed");
  expect(() => adaptGraphPage(env({ items: [task.data], next_cursor: null, executions: [execution, execution] }), project, "task")).toThrow();
});

test("work read: readiness state, blocker titles and parent; an older server reads as unknown, never ready (item 2)", () => {
  const work = { task_id: id, task_state: "active", version: "1", readiness: { state: "waiting", blockers: [{ edge_id: uuid(30), id: uuid(31), title: "Lease", task_state: "active", satisfied: false }], complete: true }, parent: { id: uuid(9), kind: null, title: null, task_state: null, edge_id: uuid(10) }, execution: null };
  const w = adaptTaskWork(env(work), project, id).data;
  expect(w.state).toBe("waiting"); expect(w.blockers[0]!.title).toBe("Lease"); expect(w.parent?.title).toBeNull();
  const { state: _state, ...readiness } = work.readiness;
  expect(adaptTaskWork(env({ ...work, readiness }), project, id).data.state).toBe("unknown");
  // Lesson W77: a readiness value a newer server adds reads as unrecognized ("Unknown (blocked)"), never fails the read.
  const future = adaptTaskWork(env({ ...work, readiness: { ...work.readiness, state: "blocked" } }), project, id).data;
  expect([future.state, future.reported]).toEqual(["unrecognized", "blocked"]);
  // Anything that isn't a bounded identifier still fails.
  for (const state of [5, null, "", "x".repeat(65), "<b>held</b>", "held now"]) expect(() => adaptTaskWork(env({ ...work, readiness: { ...work.readiness, state } }), project, id), String(state)).toThrow();
  // An older server has no `reasons`: none.
  expect(w.reasons).toEqual([]);
});

test("work read: the server's held example (aq-server #99) keeps the state and AQ's hold reason", () => {
  const w = adaptTaskWork(workExample, workExample.project.id, workExample.data.task_id).data;
  expect(w.state).toBe("held"); expect(w.reported).toBe("held");
  expect(w.reasons).toEqual(workExample.data.readiness.reasons);
  expect(w.execution?.status).toBe("finished");
  const readiness = workExample.data.readiness, reason = readiness.reasons[0]!;
  const withReasons = (reasons: unknown) => ({ ...workExample, data: { ...workExample.data, readiness: { ...readiness, reasons } } });
  for (const code of ["result_ready", "result_ready_no_delivery_policy"]) {
    const delivery = { code, attempt_id: reason.attempt_id, result_id: uuid(98), message: "The recorded result is waiting for delivery." };
    const stop = { ...reason, code: "attempt_stopped_not_released" };
    const recorded = adaptTaskWork(withReasons([stop, delivery]), project, id).data;
    expect(recorded.reasons).toEqual([stop, delivery]);
    expect(holdStatus(recorded)).toBe(code === "result_ready" ? "Result recorded · awaiting delivery" : "Awaiting owner · delivery policy inactive");
    const budget = { ...reason, code: "task_held", hold_reason: "task_sandbox_minutes_budget_exhausted" };
    const held = adaptTaskWork(withReasons([reason, delivery, budget]), project, id).data;
    expect(holdStatus(held)).toBe("Progress blocked · task sandbox minutes budget exhausted");
    expect(() => adaptTaskWork(withReasons([{ ...delivery, result_id: "invalid" }]), project, id)).toThrow();
  }
  // A pause recorded before the first attempt names no attempt; every task hold says what ends it.
  const paused = { code: "task_held", attempt_id: null, status: "paused", hold_reason: "paused", ends_on: "the task is resumed (task.resume)", message: "The task is paused." };
  const pausedWork = adaptTaskWork(withReasons([paused]), project, id).data;
  expect(pausedWork.reasons[0]).toEqual({ code: "task_held", hold_reason: "paused", ends_on: "the task is resumed (task.resume)", message: "The task is paused." });
  // A hold code this bundle doesn't know still shows AQ's message.
  expect(adaptTaskWork(withReasons([{ ...reason, code: "attempt_parked" }]), project, id).data.reasons[0]!.code).toBe("attempt_parked");
  for (const bad of [null, [{ ...reason, message: "" }], [{ ...reason, attempt_id: "x" }], [{ ...reason, code: 3 }], Array(9).fill(reason)])
    expect(() => adaptTaskWork(withReasons(bad), project, id)).toThrow();
});

test("work read: the server's recovery waits, owner retry with an attempt and up to 8 reasons adapt (aq-server #271)", () => {
  const readiness = workExample.data.readiness, reason = readiness.reasons[0]!;
  const withReasons = (reasons: unknown) => ({ ...workExample, data: { ...workExample.data, readiness: { ...readiness, reasons } } });
  const recovery = [
    ["closure_does_not_prove_nonstart", "aq_operator", "original_launch_evidence_reconciled", "Launch closure unconfirmed"],
    ["closed_launch_settlement_pending", "aq_scheduler", "closed_launch_settlement", "Waiting for launch settlement"],
    ["stopped_result_recovery_pending", "aq_worker", "stopped_result_reconciled", "Waiting for result capture"],
    ["launch_retry_backoff", "aq_scheduler", "launch_retry_backoff_elapsed", "Waiting for launch retry"],
  ].map(([code, blocker_owner, wake_condition, short]) => ({ raw: { code, attempt_id: reason.attempt_id, blocker_owner, wake_condition, next_check_at_ms: 1_800_000_000_000, message: `AQ is waiting: ${code}.` }, short }));
  for (const { raw, short } of recovery) {
    const w = adaptTaskWork(withReasons([raw]), project, id).data;
    const { wake_condition: _wake, ...evidence } = raw;
    expect(w.reasons).toEqual([evidence]);
    expect(holdStatus(w)).toBe(short);
    const { next_check_at_ms: _next, ...noCheck } = raw;
    expect(adaptTaskWork(withReasons([noCheck]), project, id).data.reasons).toHaveLength(1);
    for (const bad of [{ ...raw, attempt_id: undefined }, { ...raw, attempt_id: null }, { ...raw, status: "finished" }])
      expect(() => adaptTaskWork(withReasons([bad]), project, id), JSON.stringify(bad)).toThrow();
  }
  const retry = { code: "owner_retry_pending", operation_id: uuid(70), attempt_id: uuid(71), hold_reason: "lineage_retry_budget_exhausted", blocker_owner: "aq_worker", wake_condition: "prior_execution_verified", next_check_at_ms: 1_800_000_000_000, message: "Your retry waits for AQ to verify the prior attempt." };
  const pending = adaptTaskWork(withReasons([retry]), project, id).data;
  const { operation_id: _operation, wake_condition: _wake, ...retryEvidence } = retry;
  expect(pending.reasons).toEqual([retryEvidence]);
  const bare = adaptTaskWork(withReasons([{ ...retry, attempt_id: null, hold_reason: null }]), project, id).data;
  const { attempt_id: _attempt, hold_reason: _hold, ...bareEvidence } = retryEvidence;
  expect(bare.reasons).toEqual([bareEvidence]);
  expect(holdStatus(bare)).toBe("Waiting for owner retry check");
  for (const bad of [{ ...retry, attempt_id: "x" }, { ...retry, status: "finished" }, { ...retry, hold_reason: "" }])
    expect(() => adaptTaskWork(withReasons([bad]), project, id), JSON.stringify(bad)).toThrow();
  const eight = [reason, retry, ...recovery.map(r => r.raw), { code: "delivery_settlement_pending", attempt_id: reason.attempt_id, result_id: uuid(80), blocker_owner: "aq_delivery", wake_condition: "delivery_reconciliation", next_check_at_ms: null, message: "Delivery is settling." }, { code: "swarm_concurrency_limit_reached", provider: "claude", intelligence_class: "standard-high", message: "The swarm is at its concurrency limit." }];
  expect(eight).toHaveLength(8);
  expect(adaptTaskWork(withReasons(eight), project, id).data.reasons.map(r => r.code)).toEqual(eight.map(r => r.code));
});

test("work read: the live held tasks of 2026-12-25 adapt: long delivery evidence, and an attempt named without its status", () => {
  expect(heldLive).toHaveLength(8);
  for (const raw of heldLive) {
    const w = adaptTaskWork(raw, raw.project.id, raw.data.task_id).data;
    expect(w.state).toBe("held");
    expect(w.reasons.map(r => [r.code, r.message, r.attempt_id])).toEqual(raw.data.readiness.reasons.map(r => [r.code, r.message, r.attempt_id]));
  }
  const first = heldLive[0]!, { readiness } = first.data;
  const source = readiness.reasons.find(r => r.code === "stopped_source_not_found")!;
  const read = (reason: unknown) => adaptTaskWork({ ...first, data: { ...first.data, readiness: { ...readiness, reasons: [reason] } } }, first.project.id, first.data.task_id).data.reasons[0];
  expect(read(source)).not.toHaveProperty("status");
  expect(read({ ...source, code: "owner_retry_evidence_wait_expired", attempt_id: null, hold_reason: null })?.code).toBe("owner_retry_evidence_wait_expired");
  for (const bad of [{ ...source, attempt_id: "x" }, { ...source, status: "" }, { ...source, status: null }, { ...source, hold_reason: null }, { ...source, message: 5 }]) expect(() => read(bad), JSON.stringify(bad)).toThrow();
});

test("work read: routing is optional; the server's routed and waiting shapes adapt, malformed ones fail (spec 0011 §8)", () => {
  // The exact objects aq-server's it_dashboard human_work test pins (work_read_reports_waiting_then_routed).
  const routed = { state: "routed", since_ms: 1790000000000, route: { class: "standard-high", harnesses: ["codex"], providers: ["openai"], prefer: [], lane: "backend", provider_intent: "any", source: "owner", policy_digest: null } };
  const waiting = { state: "waiting", since_ms: 1767225600000 };
  const { routing: _routing, ...unrouted } = workExample.data;
  const read = (routing?: unknown) => adaptTaskWork(env({ ...unrouted, ...(routing === undefined ? {} : { routing }) }), project, workExample.data.task_id).data;
  // A route's class is a level's id; the server decides which levels exist.
  expect(read({ ...routed, route: { ...routed.route, class: "fast-high" } }).routing?.route?.class).toBe("fast-high");
  expect(read().routing).toBeUndefined();
  expect(read(routed).routing).toEqual(routed);
  const preferences = { ...routed, route: { ...routed.route, prefer_harnesses: ["claude", "codex"], prefer_providers: ["anthropic"] } };
  expect(read(preferences).routing).toEqual(preferences);
  expect(() => read({ ...preferences, route: { ...preferences.route, prefer_harnesses: "claude" } })).toThrow();
  expect(read(waiting).routing).toEqual(waiting);
  expect(read({ state: "unrouted" }).routing).toEqual({ state: "unrouted" });
  for (const bad of [null, "waiting", { state: "unrouted", since_ms: 5 }, { state: "unrouted", route: routed.route }, { ...waiting, state: "later" }, { ...waiting, since_ms: -1 }, { ...waiting, since_ms: "5" }, { state: "waiting" }, { ...waiting, route: routed.route },
    { ...routed, route: undefined }, { ...routed, route: { ...routed.route, class: "Fast High" } }, { ...routed, route: { ...routed.route, class: "" } }, { ...routed, route: { ...routed.route, harnesses: "codex" } },
    { ...routed, route: { ...routed.route, lane: 4 } }, { ...routed, route: { ...routed.route, providers: Array(33).fill("p") } }, { ...routed, route: { ...routed.route, source: "<b>" } }])
    expect(() => read(bad), JSON.stringify(bad)).toThrow();
});

test("work read: the task's role and its source; role and level holds name no attempt; what the attempt ran with is optional (spec 0014)", () => {
  const example = adaptTaskWork(workExample, workExample.project.id, workExample.data.task_id).data;
  expect(example.role).toEqual({ id: "developer", source: "project_default" });
  const base = { task_id: id, task_state: "active", version: "1", parent: null };
  const read = (extra: Record<string, unknown>) => adaptTaskWork(env({ ...base, readiness: { state: "ready", blockers: [], complete: true, reasons: [] }, execution: null, ...extra }), project, id).data;
  expect(read({ role: { id: "reviewer", source: "task" } }).role).toEqual({ id: "reviewer", source: "task" });
  // A server from before roles states none.
  expect(read({}).role).toBeUndefined();
  for (const role of [null, "reviewer", { id: "reviewer" }, { id: "", source: "task" }, { id: "reviewer", source: "router" }]) expect(() => read({ role }), JSON.stringify(role)).toThrow();
  // The exact reasons aq-role-settings `RoleHold::shown` and `LevelHold::shown` produce.
  const disabled = { code: "role_disabled", role: "reviewer", message: "AQ does not offer this task: its role `reviewer` is disabled. Enable the role in Settings or change the task's role." };
  const missing = { code: "role_missing", role: "tester", message: "AQ does not offer this task: its role `tester` does not exist. Change the task's role or the project's default role." };
  const level = { code: "level_missing", level: "deep-max", message: "AQ does not offer this task: it was routed to `deep-max`, and no intelligence profile `deep-max` exists. Add that intelligence profile in Settings or route the task again." };
  const held = (reasons: unknown[]) => read({ readiness: { state: "held", blockers: [], complete: true, reasons } });
  expect(held([disabled, missing, level]).reasons).toEqual([disabled, missing, level]);
  expect(held([disabled]).state).toBe("held");
  for (const bad of [{ ...disabled, role: "" }, { ...disabled, status: "finished" }, { ...disabled, attempt_id: "x" }, { ...level, level: 4 }, { code: "role_disabled", role: "reviewer" }]) expect(() => held([bad]), JSON.stringify(bad)).toThrow();
  const ranWith = { role: "developer", level: "standard-high", provider: "anthropic", model: "claude-opus", reasoning: "high", harness: "claude", execution_profile: "sandbox", snapshot_digest: "a".repeat(64) };
  const execution = { task_id: id, attempt_id: uuid(20), session_id: uuid(21), status: "running" };
  expect(read({ execution: { ...execution, ran_with: ranWith } }).execution?.ran_with).toEqual(ranWith);
  // An attempt from before roles: the server fills the summary from the launch record and sends a null digest.
  expect(read({ execution: { ...execution, ran_with: { ...ranWith, snapshot_digest: null } } }).execution?.ran_with).toEqual({ ...ranWith, snapshot_digest: null });
  // An attempt from before roles has no such record.
  expect(read({ execution }).execution).toEqual({ attempt_id: uuid(20), session_id: uuid(21), status: "running" });
  for (const bad of ["developer", { ...ranWith, model: 7 }, { ...ranWith, level: undefined }]) expect(() => read({ execution: { ...execution, ran_with: bad } }), JSON.stringify(bad)).toThrow();
  const history = (attempt: Record<string, unknown>) => adaptTaskHistory({ ...historyExample, data: { ...historyExample.data, attempts: [attempt] } }, historyExample.project.id, historyExample.data.task_id).data.attempts[0]!;
  const attempt = { attempt_id: uuid(20), session_id: uuid(21), holds_task: false, status: "failed" };
  expect(history({ ...attempt, ran_with: ranWith }).ran_with).toEqual(ranWith);
  expect(history(attempt)).toEqual(attempt);
});

test("history read: the server's example changes (aq-server #99); an older server has none", () => {
  const page = adaptTaskHistory(historyExample, historyExample.project.id, historyExample.data.task_id).data;
  expect(page.items.map(i => i.change?.summary ?? null)).toEqual(["created", "created as active", "priority 0 → 5", "added blocks from 00000000", "links changed", "active → completed", null]);
  expect(page.items[2]!.change!.fields).toEqual([{ field: "priority", from: "0", to: "5" }]);
  expect(page.items[3]!.change!.edge).toEqual({ edge_type: "blocks", direction: "incoming", node_id: uuid(6) });
  expect(page.items[0]!.actor_id).toBe("owner@localhost");
  const item = historyExample.data.items[2]! as (typeof historyExample.data.items)[number] & { change: NonNullable<(typeof historyExample.data.items)[2]['change']> }, withChange = (change: unknown) => ({ ...historyExample, data: { ...historyExample.data, items: [{ ...item, change }] } });
  const { change: _change, ...older } = item;
  expect(adaptTaskHistory({ ...historyExample, data: { ...historyExample.data, items: [older] } }, project, id).data.items[0]!.change).toBeNull();
  // A field name a newer server adds is kept; a partial change keeps complete=false.
  expect(adaptTaskHistory(withChange({ summary: "", fields: [{ field: "deadline", from: null, to: null }], edge: null, complete: false }), project, id).data.items[0]!.change)
    .toEqual({ summary: "", fields: [{ field: "deadline", from: null, to: null }], edge: null, complete: false });
  for (const bad of [{ ...item.change, summary: "s".repeat(513) }, { ...item.change, fields: [{ field: "priority", from: 0, to: "5" }] }, { ...item.change, complete: "yes" },
    { ...item.change, edge: { edge_type: "blocks", direction: "sideways", node_id: uuid(6) } }, { ...item.change, fields: Array(17).fill(item.change!.fields[0]) }, "changed"])
    expect(() => adaptTaskHistory(withChange(bad), project, id)).toThrow();
});

test("history read: entries and attempts (items 4, 5)", () => {
  const h = { task_id: id, items: [{ sequence: "7", entry_id: uuid(40), category: "lifecycle", operation: "set_task_state", actor_id: "owner@example.test", reason: null, created_at: "2026-11-06T10:00:00Z" }], next_cursor: "c", attempts: [{ attempt_id: uuid(41), session_id: uuid(42), holds_task: true, status: "running" }], attempts_truncated: false };
  const page = adaptTaskHistory(env(h), project, id).data;
  expect(page.items[0]!.operation).toBe("set_task_state"); expect(page.attempts[0]!.holds_task).toBe(true);
  expect(() => adaptTaskHistory(env({ ...h, items: [{ ...h.items[0], category: "other" }] }), project, id)).toThrow();
  expect(() => adaptTaskHistory(env({ ...h, attempts: [h.attempts[0], h.attempts[0]] }), project, id)).toThrow();
});

test("summary read: descendant counts (item 6)", () => {
  const s = { task_id: id, scope: "descendants", implementation: { total: "3", by_state: { draft: "1", active: "1", completed: "1", canceled: "0", unknown: "0" }, complete: false }, delivery: { state: "unavailable", owner: "D1" } };
  expect(adaptTaskSummary(env(s), project, id).data).toEqual({ total: "3", by_state: s.implementation.by_state, complete: false });
  expect(() => adaptTaskSummary(env({ ...s, scope: "children" }), project, id)).toThrow();
});

test("comments: the pinned human-graph example adapts, tombstones carry no body (item 13)", () => {
  const thread = adaptTaskComments(comments, comments.project.id, comments.data.task_id).data;
  expect(thread.items.map(c => c.author.kind)).toEqual(["owner", "owner", "agent"]);
  expect(thread.items[1]!.body).toBeNull(); expect(thread.items[1]!.can_edit).toBe(false);
  expect(thread.next_cursor).toBe("opaque-encrypted-cursor");
  const live = comments.data.items[0]!;
  expect(() => adaptTaskComments({ ...comments, data: { ...comments.data, items: [{ ...live, body: null }] } }, comments.project.id, comments.data.task_id)).toThrow();
  expect(() => adaptTaskComments({ ...comments, data: { ...comments.data, items: [{ ...live, author: { ...live.author, kind: "robot" } }] } }, comments.project.id, comments.data.task_id)).toThrow();
});

test("comment writes freeze to the pinned dashboard-actions request shapes (item 13)", () => {
  const strip = (v: { operation_id: string; payload: Record<string, unknown> }) => ({ ...v, operation_id: "x", payload: { ...v.payload, operation_id: "x" } });
  const add = JSON.parse(freezeComment({ kind: "task.comment.add", project: commentAdd.payload.project_id, task: commentAdd.subject.id, body: commentAdd.payload.body }).bytes);
  expect(strip(add)).toEqual(strip(commentAdd));
  const edit = JSON.parse(freezeComment({ kind: "task.comment.edit", project: commentEdit.payload.project_id, comment: commentEdit.subject.id, revision: commentEdit.subject.revision, body: commentEdit.payload.body }).bytes);
  expect(strip(edit)).toEqual(strip(commentEdit));
  const del = JSON.parse(freezeComment({ kind: "task.comment.delete", project: commentDelete.payload.project_id, comment: commentDelete.subject.id, revision: commentDelete.subject.revision }).bytes);
  expect(strip(del)).toEqual(strip(commentDelete));
  expect(add.payload.operation_id).toBe(add.operation_id);
});

test("comment bodies: nonblank, at most 16 KiB of UTF-8, no control characters", () => {
  expect(commentProblem("  ")).toMatch(/Write a comment/);
  expect(commentProblem("é".repeat(8193))).toMatch(/16 KB/);
  expect(commentProblem("ok\u0007")).toMatch(/control/);
  expect(commentProblem("line one\n\tline two\r\n")).toBeNull();
});

// aq-server 09ee5e98 (spec 0014 §6.1): the last offer of a task was refused before any attempt existed. The reason is the
// serialized `aq_role_settings::refusals::OfferRefusal` with `message`, `recorded_at_ms` and, for the startup text, `limiting`.
const work = (reasons: unknown[], extra: Record<string, unknown> = {}) => env({ task_id: id, task_state: "active", version: "1", role: { id: "developer", source: "project_default" }, parent: null, execution: null,
  readiness: { state: "held", blockers: [], complete: true, reasons }, ...extra });
const overLimit = { code: "startup_over_limit", bytes: 70112, limit: 65536, execution_profile: "sandbox", profile_limit: 65536, project_ceiling: 262144, limiting: "startup_context_bytes", recorded_at_ms: 1794000000000,
  message: "AQ does not offer this task: its startup text is 70112 bytes, over the limit of 65536 bytes (startup_context_bytes of execution profile `sandbox`). Shorten the task, the role or the project's notes, or raise that limit." };
const noPlatformText = { code: "platform_text_missing", environment: "sandbox@3", recorded_at_ms: 1794000000000, message: "AQ does not offer this task: the server has no platform text for environment `sandbox@3`, and an agent is not launched without it." };

test("a refused offer is a hold reason: the startup text's two numbers and which limit it is, or the environment without platform text", () => {
  const w = adaptTaskWork(work([overLimit, noPlatformText]), project, id).data;
  expect(w.state).toBe("held");
  expect(w.reasons).toEqual([
    { code: "startup_over_limit", message: overLimit.message, recorded_at_ms: overLimit.recorded_at_ms, startup: { bytes: 70112, limit: 65536, execution_profile: "sandbox", limiting: "startup_context_bytes" } },
    { code: "platform_text_missing", message: noPlatformText.message, recorded_at_ms: noPlatformText.recorded_at_ms, environment: "sandbox@3" },
  ]);
  const ceiling = adaptTaskWork(work([{ ...overLimit, limit: 32768, project_ceiling: 32768, limiting: "project_context_bytes" }]), project, id).data;
  expect(ceiling.reasons[0]!.startup).toEqual({ bytes: 70112, limit: 32768, execution_profile: "sandbox", limiting: "project_context_bytes" });
});

test("a refusal whose numbers this bundle cannot read, and a reason code it does not know, still show AQ's message", () => {
  const w = adaptTaskWork(work([{ ...overLimit, bytes: "many" }, { code: "environment_template_unresolved", message: "AQ does not offer this task." }]), project, id).data;
  expect(w.reasons).toEqual([{ code: "startup_over_limit", message: overLimit.message, recorded_at_ms: overLimit.recorded_at_ms }, { code: "environment_template_unresolved", message: "AQ does not offer this task." }]);
  // A reason without a message is still a contract fault.
  expect(() => adaptTaskWork(work([{ code: "startup_over_limit", bytes: 1, limit: 0 }]), project, id)).toThrow();
});

test("ran_with from a launch record with an empty value is read, not a fault that blanks Status and Attempts", () => {
  const ran = { role: "coding", level: "standard-high", provider: "anthropic", model: "claude-opus-5-5", reasoning: "", harness: "claude-code", execution_profile: "sandbox", snapshot_digest: null };
  const execution = { task_id: id, attempt_id: uuid(30), session_id: uuid(31), status: "granted", ran_with: ran };
  expect(adaptTaskWork(work([], { execution, readiness: { state: "running", blockers: [], complete: true, reasons: [] } }), project, id).data.execution!.ran_with).toEqual(ran);
  const history = adaptTaskHistory(env({ task_id: id, items: [], next_cursor: null, attempts: [{ attempt_id: uuid(30), session_id: uuid(31), holds_task: true, status: "granted", ran_with: ran }], attempts_truncated: false }), project, id).data;
  expect(history.attempts[0]!.ran_with).toEqual(ran);
  expect(() => adaptTaskWork(work([], { execution: { ...execution, ran_with: { ...ran, model: 5 } } }), project, id)).toThrow();
});

test("Running filter uses the server row state, irrespective of attempt observations", () => {
  const row = (n: number, state: "ready" | "running" | "held") => ({ ...task.data, kind: "task" as const, id: uuid(n), state });
  const ready = row(1, "ready"), running = row(2, "running"), held = row(3, "held");
  const attempts = new Map([[ready.id, "running"], [running.id, "finished"]]);
  expect(filteredRows([ready, running, held], "running", false, attempts)).toEqual([running]);
  expect(runningTask(ready, "running")).toBe(false);
  expect(runningTask(running, "finished")).toBe(true);
});

test("a stopped attempt is said to hold the task only while the read names a holder", () => {
  const reason = { code: "handoff_successor_stuck", message: "Its handoff successor was refused.", recorded_at_ms: 1, attempt_id: uuid(30), status: "finished" };
  const execution = { task_id: id, attempt_id: uuid(30), session_id: uuid(31), status: "finished" };
  const explained = (value: unknown) => holdEvidence(adaptTaskWork(work([reason], { execution: value }), project, id).data).explainClaim;
  expect([explained(execution), explained(null)]).toEqual([true, false]);
});
