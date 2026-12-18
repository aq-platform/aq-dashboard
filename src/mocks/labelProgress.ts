import { http, HttpResponse } from "msw";
import prefixAll from "../../contracts/proposed/work-label-progress/prefix-group.json";
import fixture from "../../contracts/proposed/work-label-progress/tasks.json";
import task from "../../contracts/live/human-graph/examples/task.json";
import { LABEL_PROGRESS_LIMIT, validLabel } from "../api/adapters/labelProgress";

/**
 * Mock-mode label progress from the shared acceptance fixture (contracts/proposed/work-label-progress).
 * Fixture data only: the groups and tasks are labelled sample rows, not live AQ data.
 */
export function labelProgressHandlers() {
  return [http.get("/api/human/work/label-progress", ({ request }) => {
    const params = new URL(request.url).searchParams;
    const label = params.get("label"), prefix = params.get("label_prefix");
    const limit = Number(params.get("limit") ?? LABEL_PROGRESS_LIMIT);
    if ((label === null) === (prefix === null) || !validLabel(label ?? prefix) || !(limit >= 1 && limit <= LABEL_PROGRESS_LIMIT)) {
      return HttpResponse.json({ request_id: "fixture", code: "invalid_request", message: "Invalid label progress request", retryable: false }, { status: 400 });
    }
    const open = params.get("open_only") === "true";
    const groups = prefixAll.groups.filter(group => (label !== null ? group.label === label : group.label.startsWith(prefix!))
      && (!open || group.task_counts.draft + group.task_counts.active > 0));
    return HttpResponse.json({ ...prefixAll, groups: groups.slice(0, limit), has_more: groups.length > limit });
  }), http.get("/api/human/work/label-durations", () => HttpResponse.json({
    error: "identity_unavailable", message: "Fixture has no recorded lifecycle durations",
  }, { status: 503 }))];
}

/** Mock project rows for a fixture label, as the server's exact `label` filter would return them. */
export function labelFixtureNodes(label: string) {
  const authorized = new Set(fixture.authorized_workspaces);
  return fixture.tasks.filter(row => !row.deleted && authorized.has(row.workspace_id) && row.labels.includes(label)).map(row => ({
    ...task.data, id: row.id, title: `Fixture: ${row.title}`, task_state: row.task_state, labels: row.labels,
    ...(row.story_points === undefined ? {} : { story_points: row.story_points }),
  }));
}
