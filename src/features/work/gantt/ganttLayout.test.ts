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
