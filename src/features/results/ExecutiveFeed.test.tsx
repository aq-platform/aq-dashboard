import { render, screen, within } from "@testing-library/react";
import type { HighlightItem, ProgressEntry } from "../../api/wire/resultsFeedback";
import { HighlightsEmpty, MilestoneCard, SpecCompletedCard, SpecProgressCard } from "./ExecutiveFeed";

const project = "Dashboard";
const projectId = "10000000-0000-4000-8000-000000000001";
const deliveredTask = {
  task_id: "10000000-0000-4000-8000-000000000002",
  title: "Make delivery status visible",
  completed_at_ms: Date.parse("2026-12-16T10:00:00Z"),
};
const milestone: HighlightItem = {
  kind: "milestone",
  id: "10000000-0000-4000-8000-000000000003",
  project_id: projectId,
  task_id: deliveredTask.task_id,
  label: "Delivery status",
  labels: ["Delivery status"],
  headline: "Delivery status is visible",
  summary: "Project leads can see what shipped without checking individual attempts.",
  media: [],
  demo_url: "https://example.com/demo",
  pull_request_url: "https://example.com/pull/1",
  delivered_at_ms: deliveredTask.completed_at_ms,
  delivered_tasks: [],
};

test("milestone shows executive copy, media, project, time and the available links", () => {
  const { rerender } = render(<MilestoneCard item={milestone} project={project} now="2026-12-16T10:05:00Z"
    media={<img alt={milestone.headline} src="/delivery.png" />} />);
  const card = within(screen.getByRole("article", { name: milestone.headline }));
  expect(card.getByText(milestone.summary)).toBeVisible();
  expect(card.getByRole("img", { name: milestone.headline })).toBeVisible();
  expect(card.getByText(project, { exact: false })).toBeVisible();
  expect(card.getByText("5m ago")).toHaveAttribute("datetime", "2026-12-16T10:00:00.000Z");
  expect(card.getByRole("link", { name: "Open demo" })).toHaveAttribute("href", milestone.demo_url);
  expect(card.getByRole("link", { name: "Open pull request" })).toHaveAttribute("href", milestone.pull_request_url);
  expect(card.queryByText(/Attempt ID|Revision|Source base|Evidence/)).toBeNull();
  rerender(<MilestoneCard item={{ ...milestone, demo_url: null }} project={project} now="2026-12-16T10:05:00Z" />);
  expect(card.queryByRole("link", { name: "Open demo" })).toBeNull();
});

test("completed spec names its label and lists the delivered tasks", () => {
  render(<SpecCompletedCard project={project} now="2026-12-16T10:05:00Z" item={{
    ...milestone,
    kind: "spec_completed",
    task_id: null,
    delivered_tasks: [deliveredTask, { ...deliveredTask, task_id: milestone.id, title: "Show project progress" }],
  }} />);
  const card = within(screen.getByRole("article", { name: "Delivery status" }));
  expect(card.getByText("All 2 tasks delivered", { exact: false })).toBeVisible();
  expect(within(card.getByRole("list", { name: "Delivered tasks" })).getAllByRole("listitem").map(task => task.textContent))
    .toEqual([deliveredTask.title, "Show project progress"]);
});

test.each([
  { points: [3, 8], tasks: [1, 2], valueText: "3 of 8 story points done", complete: false },
  { points: [0, 0], tasks: [1, 2], valueText: "1 of 2 tasks done", complete: false },
  { points: [8, 8], tasks: [2, 2], valueText: "8 of 8 story points done", complete: true },
  { points: [0, 0], tasks: [2, 2], valueText: "2 of 2 tasks done", complete: true },
])("spec progress exposes $valueText as its accessible value", ({ tasks, points, valueText, complete }) => {
  const spec: ProgressEntry = {
    project_id: projectId, label: "Delivery status",
    tasks_completed: tasks[0]!, tasks_total: tasks[1]!,
    points_completed: points[0]!, points_total: points[1]!,
    recent: [deliveredTask],
  };
  render(<SpecProgressCard spec={spec} project={project} />);
  const bar = screen.getByRole<HTMLProgressElement>("progressbar", { name: spec.label });
  expect(bar).toHaveAttribute("aria-valuetext", valueText);
  expect([bar.value, bar.max]).toEqual(spec.points_total ? points : tasks);
  expect(screen.getByText(`${spec.tasks_completed} of ${spec.tasks_total} done`, { exact: false })).toBeVisible();
  expect(screen.getByRole("list", { name: "Recently completed tasks" })).toHaveTextContent(`Completed ${deliveredTask.title}`);
  expect(!!screen.queryByText("Complete")).toBe(complete);
});

test("a successful empty feed explains where completed work appears", () => {
  render(<HighlightsEmpty />);
  expect(screen.getByText("No milestones yet. Completed work shows as progress on its spec above.")).toBeVisible();
});
