import { DEFAULT_WORK_VIEW, WORK_VIEW_ORDER, workViewOf } from "./workView";

test("Gantt is the default and first Work view", () => {
  expect(DEFAULT_WORK_VIEW).toBe("gantt");
  expect(WORK_VIEW_ORDER).toEqual(["gantt", "list"]);
  expect(workViewOf(new URLSearchParams())).toBe("gantt");
  expect(workViewOf(new URLSearchParams("view=unknown"))).toBe("gantt");
});

test.each(["list", "graph", "gantt"])("explicit %s deep links keep their view", view => {
  expect(workViewOf(new URLSearchParams({ view }))).toBe(view);
});
