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
let playbooks = structuredClone(scopedFixtures);
let descriptions = new Map(playbooks.filter(p => !p.parent_id).map(p => [p.id, { markdown: `# ${p.name}\n\nFixture description for ${p.name}.`, revision: p.revision }]));
export function resetScopedPlaybooks() {
  playbooks = structuredClone(scopedFixtures);
  descriptions = new Map(playbooks.filter(p => !p.parent_id).map(p => [p.id, { markdown: `# ${p.name}\n\nFixture description for ${p.name}.`, revision: p.revision }]));
}
const missing = () => new HttpResponse(null, { status: 404 });
const conflict = () => HttpResponse.json({ error: "conflict", message: "Playbook changed; reload before saving." }, { status: 409 });
export const scopedPlaybookHandlers = [
  http.post(`${base}/`, async ({ request }) => {
    const body = await request.json() as Pick<ScopedPlaybook, "name" | "scope" | "purpose">;
    const created = node(crypto.randomUUID(), body.name, { scope: body.scope, purpose: body.purpose, status: "never_compiled", active_artifact: null, calls: [], reacts_to: [], entries: {} });
    playbooks.push(created); descriptions.set(created.id, { markdown: "", revision: created.revision });
    return HttpResponse.json(created, { status: 201 });
  }),
  http.get(`${base}/:id/description`, ({ params }) => {
    const description = descriptions.get(String(params.id));
    return description ? HttpResponse.json(description) : missing();
  }),
  http.put(`${base}/:id/description`, async ({ params, request }) => {
    const playbook = playbooks.find(p => p.id === params.id && !p.parent_id);
    if (!playbook) return missing();
    const body = await request.json() as { markdown: string; expected_revision: number };
    if (body.expected_revision !== playbook.revision) return conflict();
    playbook.revision++; playbook.status = "edited";
    descriptions.set(playbook.id, { markdown: body.markdown, revision: playbook.revision });
    return HttpResponse.json({ revision: playbook.revision });
  }),
  http.post(`${base}/:id/compiles`, async ({ params, request }) => {
    const playbook = playbooks.find(p => p.id === params.id && !p.parent_id);
    if (!playbook) return missing();
    const body = await request.json() as { expected_revision: number };
    if (body.expected_revision !== playbook.revision) return conflict();
    playbook.status = "compiling";
    return HttpResponse.json({ compile_id: crypto.randomUUID() });
  }),
  http.delete(`${base}/:id`, ({ params, request }) => {
    const playbook = playbooks.find(p => p.id === params.id);
    if (!playbook) return missing();
    if (Number(new URL(request.url).searchParams.get("expected_revision")) !== playbook.revision) return conflict();
    if (playbook.id === "recovery") return HttpResponse.json({ code: "playbook_assigned", assigned: [{ project_id: null, role: "default" }, { project_id: "p1", role: "developer" }, { project_id: "p2", role: "reviewer" }] }, { status: 409 });
    playbooks = playbooks.filter(p => p.id !== playbook.id && p.parent_id !== playbook.id);
    descriptions.delete(playbook.id);
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${base}/`, ({ request }) => {
    const project = new URL(request.url).searchParams.get("project_id");
    return HttpResponse.json({ items: playbooks.filter(n => !project || n.scope.kind === "server" || n.scope.project_id === project).map(({ calls: _calls, reacts_to: _reacts, entries: _entries, called_by: _called, ...node }) => node) });
  }),
  http.get(`${base}/:id/graph`, ({ params }) => playbooks.some(n => n.id === params.id) ? HttpResponse.json(scopedFixtureGraph(String(params.id))) : new HttpResponse(null, { status: 404 })),
  http.get(`${base}/:id`, ({ params }) => {
    const playbook = playbooks.find(n => n.id === params.id);
    return playbook ? HttpResponse.json(playbook) : new HttpResponse(null, { status: 404 });
  }),
];
