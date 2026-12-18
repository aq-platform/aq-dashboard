import { ContractError, isRecord } from "./contract";
import { validGraphId } from "./humanGraph";

export type DurationSample = {
  task_id: string; story_points: number | null; started_at: string; completed_at: string;
  duration_seconds: number; active_seconds: number; reopened: boolean;
};
export type DurationHistory = {
  remaining: { tasks: number; story_points: number; unestimated_tasks: number };
  samples: DurationSample[];
};
export type DurationRequest = { project_id: string; label?: string };

const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
function check(ok: unknown, field: string): asserts ok {
  if (!ok) throw new ContractError(`Invalid work durations ${field}`);
}
const timestamp = (value: unknown): value is string => typeof value === "string"
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) && Number.isFinite(Date.parse(value));

/** Pins the published duration read and its scope; only lifecycle samples supply times. */
export function adaptWorkDurations(raw: unknown, request: DurationRequest): DurationHistory {
  check(isRecord(raw) && raw.contract === (request.label === undefined
    ? "human-work-project-durations-1" : "human-work-label-durations-1"), "contract");
  check(raw.project_id === request.project_id && raw.label === request.label, "scope");
  const remaining = raw.remaining;
  check(isRecord(remaining) && count(remaining.tasks) && count(remaining.story_points)
    && count(remaining.unestimated_tasks) && remaining.unestimated_tasks <= remaining.tasks, "remaining");
  check(Array.isArray(raw.samples) && raw.samples.length <= 100, "samples");
  const samples = raw.samples.map((sample): DurationSample => {
    check(isRecord(sample) && validGraphId(sample.task_id), "task id");
    check(sample.story_points === null || (count(sample.story_points) && sample.story_points >= 1 && sample.story_points <= 1000), "points");
    check(timestamp(sample.started_at) && timestamp(sample.completed_at)
      && Date.parse(sample.completed_at) >= Date.parse(sample.started_at), "timestamps");
    check(count(sample.duration_seconds) && count(sample.active_seconds) && sample.active_seconds <= sample.duration_seconds, "duration");
    check(typeof sample.reopened === "boolean", "reopened");
    return { task_id: sample.task_id, story_points: sample.story_points, started_at: sample.started_at,
      completed_at: sample.completed_at, duration_seconds: sample.duration_seconds, active_seconds: sample.active_seconds, reopened: sample.reopened };
  });
  check(new Set(samples.map(sample => sample.task_id)).size === samples.length, "duplicate sample");
  check(isRecord(raw.completed) && raw.completed.measured === samples.length, "measured count");
  return { remaining: { tasks: remaining.tasks, story_points: remaining.story_points, unestimated_tasks: remaining.unestimated_tasks }, samples };
}
