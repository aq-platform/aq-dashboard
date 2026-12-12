/** Scoped playbooks contract (0023). Reads use the playbook ID, without a version pin. */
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
export type { ScopedStep, ScopedGraph } from "../../api/adapters/scopedPlaybookGraph";
export const compilationStatus: Record<PlaybookNode["status"], string> = {
  never_compiled: "Not compiled", compiled: "Compiled", compiling: "Compiling",
  edited: "Edited and not compiled", needs_answer: "Needs an answer", failed: "Failed",
};
