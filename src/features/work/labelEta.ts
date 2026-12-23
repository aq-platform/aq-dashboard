import type { DurationHistory, DurationSample } from "../../api/adapters/workDurations";

export const MIN_ETA_SAMPLES = 3;
export const usableSamples = (history: DurationHistory) => history.samples.filter(
  (sample): sample is DurationSample & { story_points: number } => sample.story_points !== null && sample.duration_seconds > 0,
);
export type LabelEta = { kind: "done" } | { kind: "insufficient" } | {
  kind: "estimate"; seconds: number; source: "label" | "project"; sampleCount: number;
  from: string; to: string; assumedPoints: number; unestimatedTasks: number;
};

/** Remaining work always comes from the selected label, including when project history supplies the rate. */
export function estimateLabelEta(label: DurationHistory, project?: DurationHistory): LabelEta {
  if (label.remaining.tasks === 0) return { kind: "done" };
  const local = usableSamples(label);
  const source = local.length >= MIN_ETA_SAMPLES ? "label" : "project";
  const samples = source === "label" ? local : project ? usableSamples(project) : [];
  if (samples.length < MIN_ETA_SAMPLES) return { kind: "insufficient" };
  const points = samples.map(sample => sample.story_points).sort((a, b) => a - b);
  const middle = Math.floor(points.length / 2);
  const assumedPoints = points.length % 2 ? points[middle]! : (points[middle - 1]! + points[middle]!) / 2;
  const rate = samples.reduce((sum, sample) => sum + sample.duration_seconds, 0) / points.reduce((sum, point) => sum + point, 0);
  const remaining = label.remaining.story_points + label.remaining.unestimated_tasks * assumedPoints;
  if (remaining <= 0) return { kind: "insufficient" };
  const dates = samples.map(sample => sample.completed_at).sort((a, b) => Date.parse(a) - Date.parse(b));
  return { kind: "estimate", seconds: remaining * rate, source, sampleCount: samples.length,
    from: dates[0]!, to: dates.at(-1)!, assumedPoints, unestimatedTasks: label.remaining.unestimated_tasks };
}

/** Relative elapsed work, rounded up; this is neither a calendar deadline nor a concurrency model. */
export function formatEta(seconds: number): string {
  if (seconds < 3600) return `${Math.max(1, Math.ceil(seconds / 60))} min`;
  if (seconds < 86400) return `${Math.ceil(seconds / 3600)} h`;
  return `${Math.ceil(seconds / 86400)} d`;
}
