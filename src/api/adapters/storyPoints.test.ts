import { points, validStoryPoints, MAX_STORY_POINTS } from "./storyPoints";

test.each([
  [["sp:5"], 9, 5], [["sp:5", "sp:5"], 9, 5],
  [[], 3, 3], [["sp:2"], undefined, 2], [[], undefined, null],
  [["sp:0", "sp:01", "sp:-1", "sp:1.5"], 3, 3],
  [[`sp:${MAX_STORY_POINTS + 1}`], 3, 3],
  [["sp:2", "sp:5"], 3, 3], [["sp:2", `sp:${MAX_STORY_POINTS + 1}`], 3, 3],
  [["sp:2", "sp:5"], null, null], [["sp:1000"], 9, 1000],
] as [string[], number | null | undefined, number | null][])("shared estimate labels=%j native=%s → %s", (labels, story_points, expected) => {
  expect(points({ labels, story_points })).toBe(expected);
});

test("native estimates use the same bounds", () => {
  for (const value of [0, -1, 1.5, MAX_STORY_POINTS + 1, Infinity, NaN]) {
    expect(validStoryPoints(value)).toBe(false);
    expect(points({ labels: [], story_points: value })).toBeNull();
  }
});
