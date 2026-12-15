import { ContractError, isRecord } from "./contract";
import type { DefinitionInspection, GraphStep, StepKind } from "./playbookGraph";

export type Shape = unknown;
export type Formula = { text: string; refs: { name: string; written_by: string | null }[]; names: { id: string; name: string }[] };
export type Field = { name: string; formula: Formula; required: Shape | null };
export type Details = {
  invoke: { command: string; input: Field[]; bind: string | null; answers: string[] };
  decide: { condition: Formula };
  wait: { event: string | null; correlation: Formula | null; deadline_ms: number | null; bind: string | null };
  call: { playbook_id: string; playbook_name: string; entry: string; mode: string; input: Field[]; outcomes: { name: string; returns: Shape; exit: string | null }[]; bind: string | null };
  join: { members: { key: string | null; value: string; written_by: string | null; command: string | null; playbook_id: string | null }[]; mode: string; accepted_outcomes: string[]; deadline_ms: number | null; remaining: string; bind: string | null };
  for_each: { items: Formula; body: string[]; bind: string | null };
  return: { outcome: string; output: Formula };
};
export type ScopedStep = { [K in StepKind]: {
  id: string; kind: K; title: string; raw: unknown;
  exits: { label: string; when: string; to: string | null; ends_run: boolean }[];
  error_exit: { to: string } | null;
  source: { line: number; text: string } | null;
  reference: { summary_markdown: string; url: string };
  detail: Details[K];
} }[StepKind];
export type Value = { name: string; written_by: string[]; read_by: { step_id: string; path: string }[]; shape: Shape };
export type Chain = { label: string; member: string; steps: string[] };
export type ScopedGraph = { artifact: string; entries: Record<string, string | { start: string; input: Shape; outcomes: Record<string, Shape> }>; steps: ScopedStep[]; values: Value[]; chains: Chain[] };

export function adaptScopedGraph(raw: unknown, artifact: string): DefinitionInspection {
  const invalid = () => { throw new ContractError("Invalid scoped playbook graph response"); };
  if (!isRecord(raw) || raw.artifact !== artifact || !isRecord(raw.entries) || !Array.isArray(raw.steps) || !Array.isArray(raw.values) || !Array.isArray(raw.chains)) return invalid();
  const kinds = ["invoke", "decide", "wait", "call", "join", "for_each", "return"];
  for (const step of raw.steps) {
    if (!isRecord(step) || typeof step.id !== "string" || !kinds.includes(String(step.kind)) || !isRecord(step.detail) || !Array.isArray(step.exits) || !isRecord(step.reference)) return invalid();
  }
  const graph = raw as ScopedGraph;
  const steps = new Map<string, GraphStep>(graph.steps.map(step => [step.id, {
    id: step.id, kind: step.kind, target: null, facts: [], scoped: step,
    transitions: [
      ...step.exits.filter(exit => exit.to !== null).map(exit => ({ label: exit.label, to: exit.to!, error: false, reason: exit.when })),
      ...(step.error_exit ? [{ label: "On error", to: step.error_exit.to, error: true }] : []),
    ],
  }]));
  const entries = new Map<string, string>();
  for (const [name, entry] of Object.entries(raw.entries)) {
    const start = isRecord(entry) ? entry.start : entry;
    if (typeof start !== "string") return invalid();
    entries.set(name, start);
  }
  if (!entries.size || steps.size !== graph.steps.length || [...entries.values()].some(id => !steps.has(id)) || [...steps.values()].some(step => step.transitions.some(exit => !steps.has(exit.to)))) return invalid();
  return { graph: { entries, steps, values: graph.values, chains: graph.chains }, descriptionMarkdown: null };
}
