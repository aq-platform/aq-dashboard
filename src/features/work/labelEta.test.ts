import type { DurationHistory, DurationSample } from "../../api/adapters/workDurations";
import { estimateLabelEta, formatEta } from "./labelEta";

const sample = (points: number | null, hours = 2, day = 1): DurationSample => ({
  task_id: `task-${day}`, story_points: points, started_at: `2026-12-${String(day).padStart(2, "0")}T00:00:00.000000Z`,
  completed_at: `2026-12-${String(day).padStart(2, "0")}T${String(hours).padStart(2, "0")}:00:00.000000Z`,
  duration_seconds: hours * 3600, active_seconds: hours * 3600, reopened: false,
});
const history = (samples: DurationSample[] = [], remaining = { tasks: 2, story_points: 4, unestimated_tasks: 0 }): DurationHistory => ({ samples, remaining });
const enough = [sample(2, 2, 1), sample(2, 2, 2), sample(2, 2, 3)];

test("no history, too few samples, or no estimated history cannot support an ETA", () => {
  for (const samples of [[], enough.slice(0, 2), [sample(null), sample(null), sample(null)], [sample(2, 0), sample(2, 0), sample(2, 0)]]) {
    expect(estimateLabelEta(history(samples))).toEqual({ kind: "insufficient" });
  }
});
test("all done needs no history; canceled tasks are excluded by server remaining", () => {
  expect(estimateLabelEta(history([], { tasks: 0, story_points: 0, unestimated_tasks: 0 }))).toEqual({ kind: "done" });
});
test("label history wins and reports only usable sample count and completion range", () => {
  expect(estimateLabelEta(history([...enough, sample(null, 10, 4)]), history([sample(10, 20)]))).toMatchObject({
    kind: "estimate", seconds: 4 * 3600, source: "label", sampleCount: 3,
    from: enough[0]!.completed_at, to: enough[2]!.completed_at,
  });
});
test("project fallback supplies the rate, never the project's remaining work", () => {
  expect(estimateLabelEta(history([sample(10)]), history(enough, { tasks: 99, story_points: 999, unestimated_tasks: 90 })))
    .toMatchObject({ kind: "estimate", seconds: 4 * 3600, source: "project", sampleCount: 3 });
});
test("no points remaining uses median historical points for every unestimated task", () => {
  const samples = [sample(1, 2, 1), sample(3, 2, 2), sample(5, 2, 3), sample(7, 2, 4)];
  expect(estimateLabelEta(history(samples, { tasks: 2, story_points: 0, unestimated_tasks: 2 })))
    .toMatchObject({ kind: "estimate", seconds: 4 * 3600, assumedPoints: 4, unestimatedTasks: 2 });
});
test("estimated and imputed remaining points are added deterministically", () => {
  expect(estimateLabelEta(history(enough, { tasks: 3, story_points: 4, unestimated_tasks: 1 })))
    .toMatchObject({ kind: "estimate", seconds: 6 * 3600, assumedPoints: 2 });
});
test("relative elapsed work rounds up and never shows a false zero", () => {
  expect([1, 61, 3601, 86401].map(formatEta)).toEqual(["1 min", "2 min", "2 h", "2 d"]);
});
