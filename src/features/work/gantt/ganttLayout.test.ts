import { expect, test } from "vitest";
import type { GanttSnapshot } from "./ganttData";
import { layoutGantt } from "./ganttLayout";

const snapshot = (id: string, tasks: string[], more = false): GanttSnapshot => ({
  project: { id, label: id },
  tasks: tasks.map(title => ({ id: `${id}-${title}`, title, status: "active", storyPoints: 1 })),
  dependencies: [],
  partial: more,
  read: 100,
  continuation: more ? { pages: [], cursor: "next" } : null,
});

test("a grouped project without unfinished tasks keeps its row and says why", () => {
  const layout = layoutGantt([snapshot("a", ["one"]), snapshot("b", []), snapshot("c", [], true)], true, "");
  expect(layout.groups.map(group => [group.title, group.note])).toEqual([
    ["a", undefined], ["b", "No unfinished tasks"], ["c", "No unfinished tasks in the first 100 tasks read"],
  ]);
  expect(layout.more.map(row => [row.id, row.row])).toEqual([["c", 4]]);
  expect(layout.rowCount).toBe(5);
});

test("a search hides projects without matches unless their list continues", () => {
  const layout = layoutGantt([snapshot("a", ["one"]), snapshot("b", ["two"]), snapshot("c", ["three"], true)], true, "one");
  expect(layout.groups.map(group => [group.title, group.note])).toEqual([["a", undefined], ["c", "No matching tasks in the first 100 tasks read"]]);
  expect(layout.tasks.map(task => task.title)).toEqual(["one"]);
});

test("an ungrouped partial project ends with its load-more row", () => {
  const layout = layoutGantt([snapshot("a", ["one", "two"], true)], false, "");
  expect(layout.groups).toEqual([]);
  expect(layout.more).toEqual([{ kind: "more", id: "a", title: "a", row: 2, read: 100 }]);
});

test("cross-project arrows and connected search span both project groups and keep distinct task identities", () => {
  const a = snapshot("a", ["publish"]), b = snapshot("b", ["consume", "ship"]);
  const source = a.tasks[0]!, target = b.tasks[0]!, ship = b.tasks[1]!;
  source.storyPoints = 5;
  target.id = source.id;
  const other = { project_id: "a", task_id: source.id, title: source.title, project_name: "a", enabled: true, task_state: "active" as const };
  b.cross = [{ edge_id: "cross", task_id: target.id, direction: "incoming", satisfied: false, other }];
  a.cross = [{ edge_id: "cross", task_id: source.id, direction: "outgoing", satisfied: false,
    other: { ...other, title: target.title, project_id: "b", project_name: "b" } }];
  b.dependencies = [{ id: "continue", source: target.id, target: ship.id }];
  const chart = layoutGantt([b, a], true, "ship");
  expect(chart.edges.map(e => [e.source.title, e.target.title])).toEqual([["consume", "ship"], ["publish", "consume"]]);
  expect(chart.tasks.map(t => [t.title, t.start])).toEqual([["consume", 5], ["ship", 6], ["publish", 0]]);
  expect(chart.unresolved).toBe(false);
  expect(layoutGantt([b], false, "").tasks[0]?.external.incoming).toEqual(["a · publish"]);
  source.status = "running";
  const focus = layoutGantt([a, b], true, "", "running");
  expect(focus.tasks.map(t => t.title)).toEqual(["publish", "consume", "ship"]);
  expect(focus.edges).toHaveLength(2);
  expect(layoutGantt([b], true, "", "running").tasks).toHaveLength(0);
  b.cross[0]!.other = null;
  expect(layoutGantt([b], false, "").tasks[0]?.external.incoming).toEqual(["unavailable task in another project"]);
  b.cross[0]!.satisfied = true;
  expect(layoutGantt([b], false, "").tasks[0]?.external.incoming).toEqual([]);
});

test("expanded Overview puts running work first without changing the Work order", () => {
  const project = snapshot("a", ["ready", "running"]);
  project.tasks[0]!.status = "ready";
  project.tasks[1]!.status = "running";
  expect(layoutGantt([project], false, "", "overview").tasks.map(t => t.title)).toEqual(["running", "ready"]);
  expect(layoutGantt([project], false, "").tasks.map(t => t.title)).toEqual(["ready", "running"]);
});

test("Overview follows downstream work once through forks, joins and loops without including other prerequisites", () => {
  const project = snapshot("p", ["run", "held", "waiting", "join", "other"]);
  const [run, held, waiting, join, other] = project.tasks;
  run!.status = "running";
  held!.status = "held";
  waiting!.status = "waiting";
  project.dependencies = [[run, held], [run, waiting], [held, join], [waiting, join], [other, join]]
    .map(([from, to], index) => ({ id: String(index), source: from!.id, target: to!.id }));
  const focus = () => layoutGantt([project], false, "", "running");
  const chart = focus();
  expect(chart.tasks[0]?.title).toBe("run");
  expect(chart.tasks.map(t => t.title).sort()).toEqual(["held", "join", "run", "waiting"]);
  expect(chart.edges).toHaveLength(4);
  expect(chart.tasks.find(t => t.title === "join")?.start).toBe(2);
  project.dependencies.push({ id: "loop", source: join!.id, target: held!.id });
  expect(focus().unresolved).toBe(true);
  expect(focus().tasks).toHaveLength(4);
  run!.status = "ready";
  expect(focus().tasks).toHaveLength(0);
});

test("Overview shows a merge in progress with its dependents, leaving other holds hidden", () => {
  const project = snapshot("p", ["queued", "blocked", "held"]);
  project.tasks[0]!.status = "merge_queued";
  project.tasks[1]!.status = "waiting";
  project.tasks[2]!.status = "held";
  project.dependencies = [{ id: "blocks", source: "p-queued", target: "p-blocked" }];
  const chart = layoutGantt([project], false, "", "running");
  expect(chart.tasks.map(t => t.title).sort()).toEqual(["blocked", "queued"]);
});
