import { http, HttpResponse } from "msw";
import { scopedPlaybooksBase as base, type ScopedCompileRecord, type ScopedPlaybook, type ScopedGraph, type ScopedStep } from "../features/playbooks/scopedContracts";
const node = (id: string, name: string, extra: Partial<ScopedPlaybook> = {}): ScopedPlaybook => ({
  id, name, scope: { kind: "server" }, purpose: `Fixture: ${name} workflow`, parent_id: null, revision: 1,
  status: "compiled", differing_cases: 0, active_artifact: "fixture-artifact",
  calls: ["source.retain"], reacts_to: ["task.ready"],
  entries: { main: { manual: true, takes: { task_id: "string" }, ends_with: { completed: { receipt: "string" } } } },
  called_by: [], ...extra,
});
export const scopedFixtures: ScopedPlaybook[] = [
  node("recovery", "Recovery", { status: "needs_answer", active_artifact: "recovery-current" }),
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
<<<<<<< HEAD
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
=======

const attemptTime = Date.UTC(2026, 10, 24, 12);
function compile(id: string, status: ScopedCompileRecord["status"], hour: number, extra: Partial<ScopedCompileRecord> = {}): ScopedCompileRecord {
  const created_at_ms = attemptTime + hour * 3_600_000;
  return { id, status, created_at_ms, finished_at_ms: status === "running" ? null : created_at_ms + 1000,
    by: { kind: "owner", name: "Fixture owner" }, artifact: null, active: false, abilities_changed: false,
    message: null, differences: [], ...extra };
}

const recoveryCompiles = [
  compile("recovery-review", "needs_answer", 4, {
    by: { kind: "supervisor", name: "Fixture supervisor" }, abilities_changed: true, artifact: "recovery-candidate",
    differences: [
      { case: "Review a retained source", situation: "A source receipt is available.", playbook_id: "review", step_id: "child-only",
        what: "call_input", field: "receipt", expected: { receipt: "original" }, actual: { receipt: "updated" } },
      { case: "Review without a receipt", situation: "The source receipt is missing.", playbook_id: "review", step_id: "child-only",
        what: "outcome", field: null, expected: "needs_review", actual: "completed" },
    ],
>>>>>>> refs/remotes/central/main
  }),
  compile("recovery-current", "saved", 3, { artifact: "recovery-current", active: true }),
  compile("recovery-refused", "refused", 2, { message: "The proposed changes were declined." }),
  compile("recovery-unable", "unable", 1, { message: "The description did not provide enough detail to compile." }),
  compile("recovery-original", "saved", 0, { artifact: "recovery-original", by: { kind: "agent", name: "Fixture agent" } }),
];

const descriptions: Record<string, string> = {
  "recovery-original": "Review the recovery result before returning the receipt.",
  "recovery-current": "Join recovery attempts and return the receipt.",
  "recovery-review": "Review the updated receipt before recording the result.",
};

function versionGraph(id: string, artifact: string): ScopedGraph {
  const graph = scopedFixtureGraph(id);
  if (artifact === "recovery-original") {
    return { ...graph, artifact, entries: { main: "legacy-finish" }, chains: [],
      steps: [step("legacy-finish", "return", "Return original receipt", null)] };
  }
  return { ...graph, artifact };
}

export function createScopedPlaybookHandlers() {
  const playbooks = new Map(scopedFixtures.map(playbook => [playbook.id, playbook]));
  const compiles = new Map<string, ScopedCompileRecord[]>([
    ["recovery", recoveryCompiles],
    ["routing", [compile("routing-in-progress", "running", 1)]],
    ["failed", [compile("failed-attempt", "failed", 1, { message: "The compiler stopped before saving a workflow." })]],
  ]);
  const missing = () => new HttpResponse(null, { status: 404 });

  function updatePlaybook(id: string, patch: Partial<ScopedPlaybook>) {
    const previous = playbooks.get(id);
    if (previous) playbooks.set(id, { ...previous, ...patch });
  }

  function activate(id: string, selected: ScopedCompileRecord) {
    const items = compiles.get(id) ?? [];
    compiles.set(id, items.map(item => item.id === selected.id ? { ...selected, active: true } : { ...item, active: false }));
    updatePlaybook(id, { status: "compiled", active_artifact: selected.artifact });
  }

  return [
    http.get(`${base}/`, ({ request }) => {
      const project = new URL(request.url).searchParams.get("project_id");
      return HttpResponse.json({ items: [...playbooks.values()].filter(n => !project || n.scope.kind === "server" || n.scope.project_id === project).map(({ calls: _calls, reacts_to: _reacts, entries: _entries, called_by: _called, ...node }) => node) });
    }),
    http.get(`${base}/:id/compiles`, ({ params }) => {
      const id = String(params.id);
      const playbook = playbooks.get(id);
      return playbook?.parent_id === null ? HttpResponse.json({ items: compiles.get(id) ?? [] }) : missing();
    }),
    http.post(`${base}/:id/compiles`, async ({ params, request }) => {
      const id = String(params.id);
      const playbook = playbooks.get(id);
      if (playbook?.parent_id !== null) return missing();
      const body = await request.json() as { expected_revision?: number } | null;
      if (body?.expected_revision !== playbook.revision) return new HttpResponse(null, { status: 409 });
      const items = compiles.get(id) ?? [];
      const next = compile(`${id}-compile-${items.length + 1}`, "running", 5 + items.length);
      compiles.set(id, [next, ...items]);
      updatePlaybook(id, { status: "compiling" });
      return HttpResponse.json({ compile_id: next.id });
    }),
    http.get(`${base}/:id/compiles/:cid/description`, ({ params }) => {
      const record = compiles.get(String(params.id))?.find(item => item.id === params.cid && item.status === "saved");
      return record ? HttpResponse.json({ markdown: descriptions[record.id] ?? "" }) : missing();
    }),
    http.post(`${base}/:id/compiles/:cid/answer`, async ({ params, request }) => {
      const id = String(params.id);
      const [latest, ...older] = compiles.get(id) ?? [];
      if (!latest || latest.id !== params.cid || latest.status !== "needs_answer") return missing();
      const body = await request.json() as { answer?: string } | null;
      if (body?.answer === "intended") {
        activate(id, { ...latest, status: "saved", differences: [] });
      } else if (body?.answer === "keep") {
        compiles.set(id, [{ ...latest, status: "refused", message: "The previous behaviour was kept.", differences: [] }, ...older]);
        updatePlaybook(id, { status: "compiled" });
      } else {
        return new HttpResponse(null, { status: 400 });
      }
      if (id === "recovery") updatePlaybook("review", { status: "compiled", differing_cases: 0 });
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(`${base}/:id/compiles/:cid/restore`, ({ params }) => {
      const id = String(params.id);
      const record = compiles.get(id)?.find(item => item.id === params.cid && item.status === "saved");
      if (!record) return missing();
      activate(id, record);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(`${base}/:id/graph`, ({ params, request }) => {
      const id = String(params.id);
      const playbook = playbooks.get(id);
      if (!playbook) return missing();
      const compileId = new URL(request.url).searchParams.get("compile");
      if (!compileId) return HttpResponse.json(playbook.active_artifact ? versionGraph(id, playbook.active_artifact) : scopedFixtureGraph(id));
      const record = compiles.get(id)?.find(item => item.id === compileId && item.status === "saved");
      return record?.artifact ? HttpResponse.json(versionGraph(id, record.artifact)) : missing();
    }),
    http.get(`${base}/:id`, ({ params }) => {
      const playbook = playbooks.get(String(params.id));
      return playbook ? HttpResponse.json(playbook) : missing();
    }),
  ];
}
