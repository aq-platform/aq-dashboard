import { http, HttpResponse } from "msw";
import { PLAYBOOK_SETTINGS_PATH, SCOPED_PLAYBOOKS_PATH, type PlaybookChoice, type PlaybookSettings } from "../api/scopedPlaybookSettings";

export function scopedPlaybookSettingsHandlers(projectId = "") {
  const books: PlaybookChoice[] = [
    { id: "routing", name: "routing", scope: { kind: "server" }, reacts_to: ["aq.work.route_needed"] },
    { id: "delivery", name: "delivery", scope: { kind: "server" }, reacts_to: ["aq.work.result_ready"] },
    { id: "manual", name: "Fixture manual playbook", scope: { kind: "server" }, reacts_to: [] },
    { id: "project-routing", name: "Fixture project routing", scope: { kind: "project", project_id: projectId }, reacts_to: ["aq.work.route_needed"] },
    { id: "other-project", name: "Fixture other project", scope: { kind: "project", project_id: "p2" }, reacts_to: [] },
  ];
  const settings: PlaybookSettings = { revisions: {}, values: {
    "global.playbooks.routing": "routing", "global.playbooks.delivery": "delivery",
    "global.playbooks.supervisor_fix_attempts": 3, "global.playbooks.max_run_depth": 3,
  } };
  return [
    ...(!projectId ? [] : [http.get(`${SCOPED_PLAYBOOKS_PATH}/`, ({ request }) => {
      const project = new URL(request.url).searchParams.get("project_id");
      return HttpResponse.json({ items: books.filter(book => book.scope.kind === "server" || book.scope.project_id === project) });
    }),
    http.get(`${SCOPED_PLAYBOOKS_PATH}/:id`, ({ params }) => {
      const book = books.find(book => book.id === params.id);
      return book ? HttpResponse.json(book) : HttpResponse.json({ error: "not_found" }, { status: 404 });
    })]),
    http.get(PLAYBOOK_SETTINGS_PATH, ({ request }) => {
      const key = new URL(request.url).searchParams.get("key")!;
      const value = Object.hasOwn(settings.values, key) ? settings.values[key] : key.endsWith(".required_checks") ? null : key.endsWith(".renumber_migrations") ? false : "";
      return HttpResponse.json({ key, revision: settings.revisions[key] ?? "0", value });
    }),
    http.put(PLAYBOOK_SETTINGS_PATH, async ({ request }) => {
      const { key, value, expected_revision, operation_id } = await request.json() as { key: string; value: PlaybookSettings["values"][string]; expected_revision: string; operation_id: string };
      if (!key || value === undefined || !operation_id) return HttpResponse.json({ error: "invalid" }, { status: 400 });
      if (expected_revision !== (settings.revisions[key] ?? "0")) return HttpResponse.json({ error: "conflict" }, { status: 409 });
      settings.values[key] = value;
      const revision = String(Number(expected_revision) + 1);
      settings.revisions[key] = revision;
      return HttpResponse.json({ key, unit: key, previous_revision: expected_revision, revision, replayed: false });
    }),
  ];
}
