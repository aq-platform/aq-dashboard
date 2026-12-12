import { http, HttpResponse } from "msw";
import { scopedPlaybooksBase as base, type ScopedPlaybook, type ScopedGraph, type ScopedStep } from "../features/playbooks/scopedContracts";
const node = (id: string, name: string, extra: Partial<ScopedPlaybook> = {}): ScopedPlaybook => ({
  id, name, scope: { kind: "server" }, purpose: `Fixture: ${name} workflow`, parent_id: null, revision: 1,
  status: "compiled", differing_cases: 0, active_artifact: "fixture-artifact",
  calls: ["source.retain"], reacts_to: ["task.ready"],
  entries: { main: { manual: true, takes: { task_id: "string" }, ends_with: { completed: { receipt: "string" } } } },
  called_by: [], ...extra,
});
export const scopedFixtures: ScopedPlaybook[] = [
  node("recovery", "Recovery"),
  node("review", "Review child", { parent_id: "recovery", status: "needs_answer", differing_cases: 2, called_by: [{ playbook_id: "recovery", playbook_name: "Recovery", step_id: "review" }] }),
  node("routing", "Routing", { status: "compiling" }),
  node("edited", "Edited workflow", { status: "edited" }),
  node("failed", "Failed workflow", { status: "failed" }),
  node("new", "New workflow", { status: "never_compiled", active_artifact: null }),
  node("project-policy", "Project policy", { scope: { kind: "project", project_id: "p1" } }),
  node("project-child", "Project child", { scope: { kind: "project", project_id: "p1" }, parent_id: "project-policy", differing_cases: 1 }),
  node("second-project", "Second project policy", { scope: { kind: "project", project_id: "p2" } }),
];
function step(id: string, kind: ScopedStep["kind"], title: string, to: string | null): ScopedStep {
  return { id, kind, title, raw: { id, kind }, exits: [{ label: to ? "no_match" : "completed", when: null, to, ends_run: !to }],
    error_exit: null, source: { line: 1, text: title }, reference: { summary_markdown: `${title} reference`, url: "" }, detail: kind === "join" ? { members: [], mode: "any", accepted_outcomes: [], deadline_ms: null, remaining: [], bind: null } : { outcome: "completed", output: { text: "receipt", refs: [], names: [] } } };
}
export function scopedFixtureGraph(id: string): ScopedGraph {
  const child = id === "review" || id === "project-child";
  return { artifact: `fixture-${id}`, entries: { main: child ? "child-only" : "join-one" },
    steps: child ? [step("child-only", "return", "Child result", null)] : [step("join-one", "join", "First join", "join-two"), step("join-two", "join", "Second join", "finish"), step("finish", "return", "Finish", null)],
    values: [], chains: child ? [] : [{ label: "Recovery attempts", member: "worker", steps: ["join-one", "join-two"] }] };
}
export const scopedPlaybookHandlers = [
  http.get(`${base}/`, ({ request }) => {
    const project = new URL(request.url).searchParams.get("project_id");
    return HttpResponse.json({ items: scopedFixtures.filter(n => !project || n.scope.kind === "server" || n.scope.project_id === project).map(({ calls: _calls, reacts_to: _reacts, entries: _entries, called_by: _called, ...node }) => node) });
  }),
  http.get(`${base}/:id/graph`, ({ params }) => scopedFixtures.some(n => n.id === params.id) ? HttpResponse.json(scopedFixtureGraph(String(params.id))) : new HttpResponse(null, { status: 404 })),
  http.get(`${base}/:id`, ({ params }) => {
    const playbook = scopedFixtures.find(n => n.id === params.id);
    return playbook ? HttpResponse.json(playbook) : new HttpResponse(null, { status: 404 });
  }),
];
