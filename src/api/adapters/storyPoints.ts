export const MAX_STORY_POINTS = 1000;

export function validStoryPoints(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_STORY_POINTS;
}

/** Distinct valid-format labels take precedence only when exactly one estimate is present. */
export function points(node: { labels: string[]; story_points?: number | null }): number | null {
  const estimates = [...new Set(node.labels.filter(label => /^sp:[1-9]\d*$/.test(label)))];
  if (estimates.length === 1) {
    const value = Number(estimates[0]!.slice(3));
    if (validStoryPoints(value)) return value;
  }
  return validStoryPoints(node.story_points) ? node.story_points : null;
}

export function storyPointsProblem(value: string): string | null {
  const text = value.trim();
  return text && (!/^[1-9]\d*$/.test(text) || !validStoryPoints(Number(text)))
    ? `Enter a whole number from 1 to ${MAX_STORY_POINTS}.`
    : null;
}
