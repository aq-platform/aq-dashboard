/** Scoped playbooks contract (0023). */
export const scopedPlaybooks = import.meta.env.VITE_SCOPED_PLAYBOOKS === "true";
export { SCOPED_PLAYBOOKS_PATH as scopedPlaybooksBase } from "../../api/scopedPlaybookSettings";
export type Shape = unknown;
export type PlaybookNode = {
  id: string; name: string; scope: { kind: "server" } | { kind: "project"; project_id: string };
  purpose: string; parent_id: string | null; revision: number;
  status: "never_compiled" | "compiled" | "compiling" | "edited" | "needs_answer" | "failed";
  differing_cases: number; active_artifact: string | null;
};
export type ScopedPlaybook = PlaybookNode & {
  calls: string[]; reacts_to: string[];
  entries: Record<string, { manual: boolean; takes: Shape; ends_with: Record<string, Shape> }>;
  called_by: { playbook_id: string; playbook_name: string; step_id: string }[];
};
export type { ScopedStep, ScopedGraph } from "../../api/adapters/scopedPlaybookGraph";
export type CompileDifference = {
  case: string; situation: string; playbook_id: string; step_id: string;
  what: "call_input" | "outcome" | "missing_call" | "extra_call";
  field: string | null; expected: unknown; actual: unknown;
};
type Author = { kind: "owner" | "supervisor" | "agent"; name: string };
export type ScopedCompileRecord = {
  id: string; status: "running" | "saved" | "needs_answer" | "refused" | "unable" | "failed";
  created_at_ms: number; finished_at_ms: number | null;
  by: Author; edited_by?: Author | null;
  artifact: string | null; active: boolean; abilities_changed: boolean;
  message: string | null; differences: CompileDifference[];
};
export type CompileAnswer = "keep" | "intended";

export const compilationStatus: Record<PlaybookNode["status"], string> = {
  never_compiled: "Not compiled", compiled: "Compiled", compiling: "Compiling",
  edited: "Edited and not compiled", needs_answer: "Needs an answer", failed: "Failed",
};
