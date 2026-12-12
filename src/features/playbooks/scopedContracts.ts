/** Scoped playbooks contract (0023). */
export const scopedPlaybooks = import.meta.env.VITE_SCOPED_PLAYBOOKS === "true";
export const scopedPlaybooksBase = "/api/playbooks";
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
<<<<<<< HEAD
export type { ScopedStep, ScopedGraph } from "../../api/adapters/scopedPlaybookGraph";
=======
export type CompileDifference = {
  case: string; situation: string; playbook_id: string; step_id: string;
  what: "call_input" | "outcome" | "missing_call" | "extra_call";
  field: string | null; expected: unknown; actual: unknown;
};
export type ScopedCompileRecord = {
  id: string; status: "running" | "saved" | "needs_answer" | "refused" | "unable" | "failed";
  created_at_ms: number; finished_at_ms: number | null;
  by: { kind: "owner" | "supervisor" | "agent"; name: string };
  artifact: string | null; active: boolean; abilities_changed: boolean;
  message: string | null; differences: CompileDifference[];
};
export type CompileAnswer = "keep" | "intended";
export type ScopedStep = {
  id: string; kind: "invoke" | "decide" | "wait" | "call" | "join" | "for_each" | "return";
  title: string; raw: unknown;
  exits: { label: string; when: unknown; to: string | null; ends_run: boolean }[];
  error_exit: { to: string } | null; source: { line: number; text: string } | null;
  reference: { summary_markdown: string; url: string }; detail: unknown;
};
export type ScopedGraph = {
  artifact: string; entries: Record<string, string>; steps: ScopedStep[];
  values: { name: string; written_by: string[]; read_by: { step_id: string; path: string }[]; shape: Shape }[];
  chains: { label: string; member: string; steps: string[] }[];
};
>>>>>>> refs/remotes/central/main
export const compilationStatus: Record<PlaybookNode["status"], string> = {
  never_compiled: "Not compiled", compiled: "Compiled", compiling: "Compiling",
  edited: "Edited and not compiled", needs_answer: "Needs an answer", failed: "Failed",
};
