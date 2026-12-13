// Deterministic Graph-contract fixtures; no server behavior is inferred here.
import type { Formula, ScopedGraph, ScopedStep, Details } from "../../api/adapters/scopedPlaybookGraph";

const formula: Formula = { text: 'input.project == "project-42"', refs: [{ name: "input.project", written_by: null }], names: [{ id: "project-42", name: "Moon landing" }] };
const input = [
  { name: "project", formula, required: { type: "string" } },
  { name: "revision", formula: { text: "draft.revision", refs: [{ name: "draft", written_by: "invoke" }], names: [] }, required: { type: "integer" } },
];
const details: Details = {
  invoke: { command: "document.publish", input, bind: "draft", answers: ["published", "rejected"] },
  decide: { condition: formula },
  wait: { event: "document.approved", correlation: formula, deadline_ms: 45000, bind: "approval" },
  call: { playbook_id: "landing-book", playbook_name: "Land on the moon", entry: "launch", mode: "child", input, outcomes: [
    { name: "landed", returns: { type: "object", properties: { location: { type: "string" } } }, exit: "success" },
    { name: "aborted", returns: { type: "object", properties: { reason: { type: "string" } } }, exit: "abort" },
    { name: "unmapped", returns: { type: "null" }, exit: null },
  ], bind: "landing" },
  join: { members: [
    { key: "publication", value: "draft", written_by: "invoke", command: "document.publish", playbook_id: null },
    { key: "flight", value: "landing", written_by: "call", command: null, playbook_id: "landing-book" },
  ], mode: "any", accepted_outcomes: ["published", "landed"], deadline_ms: 60000, remaining: "cancel", bind: "answer" },
  for_each: { items: formula, body: ["invoke", "call"], bind: "item" },
  return: { outcome: "completed", output: formula },
};
export const scopedGraphFixture: ScopedGraph = {
  artifact: "fixture-artifact",
  entries: { start: "invoke" },
  steps: (Object.keys(details) as (keyof Details)[]).map((kind, i) => ({
    id: kind, kind, title: kind === "invoke" ? "Publish" : `Inspect ${kind}`,
    raw: { kind, compiled: true },
    detail: details[kind],
    exits: kind === "decide" ? ["true", "false", "unknown"].map(label => ({ label, when: `Condition is ${label}`, to: "call", ends_run: false })) : [
      { label: "next", when: "Step completes", to: kind === "return" ? null : (["decide", "wait", "call", "join", "for_each", "return"][i] ?? "return"), ends_run: kind === "return" },
    ],
    error_exit: { to: "return" }, source: { line: i + 12, text: `${kind}: fixture document source` },
    reference: { summary_markdown: `The **${kind}** step reference.`, url: `https://example.org/reference/${kind}` },
  }) as ScopedStep),
  values: [
    { name: "draft", written_by: ["invoke"], read_by: [{ step_id: "call", path: "input.revision" }, { step_id: "join", path: "members.publication" }], shape: { type: "object", properties: { revision: { type: "integer" } } } },
    { name: "landing", written_by: ["call"], read_by: [{ step_id: "join", path: "members.flight" }], shape: { type: "object", properties: { location: { type: "string" } } } },
    ...["approval", "answer", "item"].map(name => ({ name, written_by: [name === "approval" ? "wait" : name === "answer" ? "join" : "for_each"], read_by: [{ step_id: "return", path: "output" }], shape: { type: "string" } })),
  ],
  chains: [{ label: "Publish", member: "draft", steps: ["wait", "join", "return"] }],
};
