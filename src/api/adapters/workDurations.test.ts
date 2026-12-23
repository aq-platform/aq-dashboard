import { adaptWorkDurations } from "./workDurations";
import { ContractError } from "./contract";
const request = { project_id: "10000000-0000-4000-8000-000000000001", label: "group:alpha" };
const sample = { task_id: "10000000-0000-4000-8000-000000000002", story_points: 2,
  started_at: "2026-12-01T00:00:00.000000Z", completed_at: "2026-12-01T02:00:00.000000Z",
  duration_seconds: 7200, active_seconds: 3600, reopened: true };
const raw = { contract: "human-work-label-durations-1", ...request,
  remaining: { tasks: 2, story_points: 4, unestimated_tasks: 1 }, completed: { measured: 1 }, samples: [sample] };
test("reads lifecycle durations and ignores unrelated generic timestamps", () => {
  expect(adaptWorkDurations({ ...raw, updated_at: "unrelated" }, request)).toEqual({ remaining: raw.remaining, samples: [sample] });
});
test("accepts a measured unestimated sample without inventing points", () => {
  expect(adaptWorkDurations({ ...raw, samples: [{ ...sample, story_points: null }] }, request).samples[0]!.story_points).toBeNull();
});
test.each([
  { contract: "human-work-label-durations-2" }, { project_id: "another-project" }, { label: "group:beta" },
  { samples: [{ ...sample, duration_seconds: -1 }] }, { samples: [{ ...sample, completed_at: "invalid" }] },
 { samples: [{ ...sample, active_seconds: 8000 }] },
  { samples: [{ ...sample, story_points: 0 }] }, { completed: { measured: 2 } },
  { remaining: { tasks: 0, story_points: 4, unestimated_tasks: 1 } },
  { samples: [sample, sample], completed: { measured: 2 } },
])("rejects malformed history or history outside the requested scope: %j", patch => {
  expect(() => adaptWorkDurations({ ...raw, ...patch }, request)).toThrow(ContractError);
});

test("project fallback pins its own contract and exact project, with no label field", () => {
  const response = { ...raw, contract: "human-work-project-durations-1", label: undefined };
  const projectRequest = { project_id: request.project_id };
  expect(adaptWorkDurations(response, projectRequest).samples).toEqual([sample]);
  expect(() => adaptWorkDurations(response, request)).toThrow(ContractError);
  expect(() => adaptWorkDurations(raw, projectRequest)).toThrow(ContractError);
  expect(() => adaptWorkDurations({ ...response, project_id: "other-project" }, projectRequest)).toThrow(ContractError);
  expect(() => adaptWorkDurations({ ...response, label: "group:alpha" }, projectRequest)).toThrow(ContractError);
});
