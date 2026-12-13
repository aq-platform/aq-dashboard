import { http, HttpResponse } from "msw";
import { PLAYBOOK_SETTINGS_PATH, SCOPED_PLAYBOOKS_PATH, type PlaybookChoice, type PlaybookSettings } from "../api/scopedPlaybookSettings";

import { fixtureProject } from "./humanGraph";

export function scopedPlaybookSettingsHandlers(projectId = fixtureProject.id) {
  const books: PlaybookChoice[] = [
    { id: "routing", name: "routing", scope: { kind: "server" }, reacts_to: ["task.ready"] },
    { id: "delivery", name: "delivery", scope: { kind: "server" }, reacts_to: ["results.ready"] },
    { id: "manual", name: "Fixture manual playbook", scope: { kind: "server" }, reacts_to: [] },
    { id: "project-routing", name: "Fixture project routing", scope: { kind: "project", project_id: projectId }, reacts_to: ["task.ready"] },
    { id: "other-project", name: "Fixture other project", scope: { kind: "project", project_id: "p2" }, reacts_to: [] },
  ];
  let settings: PlaybookSettings = { revision: "1", values: {
    "global.playbooks.routing": "routing", "global.playbooks.delivery": "delivery",
    "global.playbooks.supervisor_fix_attempts": 3, "global.playbooks.max_run_depth": 3,
  } };
  return [
    http.get(SCOPED_PLAYBOOKS_PATH, ({ request }) => {
      const project = new URL(request.url).searchParams.get("project_id");
      return HttpResponse.json({ items: books.filter(book => book.scope.kind === "server" || book.scope.project_id === project) });
    }),
    http.get(`${SCOPED_PLAYBOOKS_PATH}/:id`, ({ params }) => {
      const book = books.find(book => book.id === params.id);
      return book ? HttpResponse.json(book) : HttpResponse.json({ error: "not_found" }, { status: 404 });
    }),
    http.get(PLAYBOOK_SETTINGS_PATH, () => HttpResponse.json(settings)),
    http.put(PLAYBOOK_SETTINGS_PATH, async ({ request }) => {
      const body = await request.json() as { expected_revision: string; values: PlaybookSettings["values"] };
      if (body.expected_revision !== settings.revision) return HttpResponse.json({ error: "conflict" }, { status: 409 });
      settings = { revision: String(Number(settings.revision) + 1), values: { ...settings.values, ...body.values } };
      return HttpResponse.json(settings);
    }),
  ];
}
