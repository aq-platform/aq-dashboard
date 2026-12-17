import alpha from "../../../contracts/proposed/work-label-progress/label-alpha.json";
import prefix from "../../../contracts/proposed/work-label-progress/prefix-group.json";
import prefixOpen from "../../../contracts/proposed/work-label-progress/prefix-group-open.json";
import fixture from "../../../contracts/proposed/work-label-progress/tasks.json";
import { ContractError } from "./contract";
import { adaptLabelProgress, formatPercent, labelParam, labelProgressSearch, PROGRESS_STATES, validLabel, withLabel, type StateTotals } from "./labelProgress";
import { points } from "./storyPoints";

const zero = (): StateTotals => ({ draft: 0, active: 0, completed: 0, canceled: 0 });

/** What Graph aggregates for a label: live tasks in authorized workspaces, points by the shared precedence. */
function expectedGroup(label: string) {
  const authorized = new Set(fixture.authorized_workspaces);
  const tasks = fixture.tasks.filter(task => !task.deleted && authorized.has(task.workspace_id) && task.labels.includes(label));
  const task_counts = zero(), story_points = zero();
  let unestimated_tasks = 0;
  for (const task of tasks) {
    const state = task.task_state as keyof StateTotals;
    const value = points(task);
    task_counts[state]++;
    if (value === null) unestimated_tasks++; else story_points[state] += value;
  }
  const documents = fixture.knowledge.filter(node => !node.deleted && authorized.has(node.workspace_id) && node.labels.includes(label));
  return { task_counts, story_points, unestimated_tasks, document_count: documents.length };
}

test("the shared alpha fixture adapts exactly: counts, points, unestimated, documents and server percentages", () => {
  const { groups, has_more, unavailable_projects } = adaptLabelProgress(alpha, { label: "group:alpha" });
  expect(has_more).toBe(false);
  expect(unavailable_projects).toBe(0);
  expect(groups).toHaveLength(1);
  const group = groups[0]!;
  expect(group.task_counts).toEqual({ draft: 2, active: 1, completed: 2, canceled: 1 });
  expect(group.story_points).toEqual({ draft: 2, active: 3, completed: 8, canceled: 8 });
  expect(group.unestimated_tasks).toBe(1);
  expect(group.documents.map(document => document.title)).toEqual(["Alpha design notes", "Alpha rollout checklist"]);
  expect(group.percent_complete.by_count).toBe(40);
  expect(formatPercent(group.percent_complete.by_count!)).toBe("40%");
  expect(formatPercent(group.percent_complete.by_points!)).toBe("61.5%");
});

test("story-point parity: the dashboard's points() reproduces the server totals from the shared Graph rows", () => {
  for (const response of [alpha, prefix]) {
    for (const group of adaptLabelProgress(response, { label_prefix: "group:" }).groups) {
      expect({ task_counts: group.task_counts, story_points: group.story_points, unestimated_tasks: group.unestimated_tasks,
        document_count: group.document_count }).toEqual(expectedGroup(group.label));
    }
  }
});

test.each(fixture.precedence_cases)("shared precedence case: $case", ({ labels, story_points, expected }) => {
  expect(points({ labels, story_points })).toBe(expected);
});

test("prefix reads return both groups; open-only returns alpha only", () => {
  expect(adaptLabelProgress(prefix, { label_prefix: "group:" }).groups.map(group => group.label)).toEqual(["group:alpha", "group:beta"]);
  expect(adaptLabelProgress(prefixOpen, { label_prefix: "group:", open_only: true }).groups.map(group => group.label)).toEqual(["group:alpha"]);
});

test("zero denominators stay null and document truncation is honoured", () => {
  const group = { ...alpha.groups[0]!, task_counts: { draft: 0, active: 0, completed: 0, canceled: 3 }, story_points: zero(),
    percent_complete: { by_count: null, by_points: null }, document_count: 5, documents_truncated: true };
  const adapted = adaptLabelProgress({ ...alpha, groups: [group] }, { label: "group:alpha" }).groups[0]!;
  expect(adapted.percent_complete).toEqual({ by_count: null, by_points: null });
  expect(adapted.documents).toHaveLength(2);
  expect(adapted.documents_truncated).toBe(true);
});

test.each([
  ["another contract", { ...alpha, contract: "human-work-label-progress-2" }],
  ["a group for another label", { ...alpha, groups: [{ ...alpha.groups[0]!, label: "group:beta" }] }],
  ["a percentage above 100", { ...alpha, groups: [{ ...alpha.groups[0]!, percent_complete: { by_count: 101, by_points: null } }] }],
  ["a missing percentage", { ...alpha, groups: [{ ...alpha.groups[0]!, percent_complete: { by_count: 40 } }] }],
  ["a fractional count", { ...alpha, groups: [{ ...alpha.groups[0]!, task_counts: { ...alpha.groups[0]!.task_counts, draft: 1.5 } }] }],
  ["fewer documents without truncation", { ...alpha, groups: [{ ...alpha.groups[0]!, document_count: 3 }] }],
  ["a missing has_more", { ...alpha, has_more: undefined }],
])("rejects %s", (_name, raw) => {
  expect(() => adaptLabelProgress(raw, { label: "group:alpha" })).toThrow(ContractError);
});

test("prefix responses must stay inside the prefix", () => {
  expect(() => adaptLabelProgress(prefix, { label_prefix: "group:a" })).toThrow(ContractError);
});

test("labels are opaque, bounded and exact", () => {
  expect(validLabel("group:alpha")).toBe(true);
  expect(labelParam(" group:alpha")).toBe(" group:alpha");
  expect(validLabel("")).toBe(false);
  expect(validLabel("a\u0007b")).toBe(false);
  expect(validLabel("x".repeat(128))).toBe(true);
  expect(validLabel("é".repeat(65))).toBe(false);
  expect(labelParam(null)).toBeNull();
});

test("request and URL parameters", () => {
  expect(labelProgressSearch({ label: "group:alpha" }).toString()).toBe("label=group%3Aalpha");
  expect(labelProgressSearch({ label_prefix: "group:", open_only: true, limit: 100 }).toString()).toBe("label_prefix=group%3A&open_only=true&limit=100");
  const next = new URLSearchParams(withLabel("?scope=all&q=slice&state=completed&cursor=x&focus=1&view=gantt", "group:alpha"));
  expect(Object.fromEntries(next)).toEqual({ scope: "all", q: "slice", state: "completed", view: "gantt", focus: "1", label: "group:alpha" });
  expect(PROGRESS_STATES).toEqual(["draft", "active", "completed", "canceled"]);
});
