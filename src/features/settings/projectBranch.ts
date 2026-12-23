import { apiSend, ApiError } from "../../api/client";
import { canonicalUuid, isRecord, positiveInteger } from "../../api/adapters/contract";

// aq-server 5dbdf2e (PR #940), project_bindings/branch.rs; owner-only project.admin.
export type BranchRequest = { operation_id: string; expected_revision: number; branch: string };
export type BranchResult = { kind: "confirmed"; branch: string } | { kind: "refused"; reasons: string[] } | { kind: "unknown" };
export function isBranchRequest(value: unknown): value is BranchRequest | null {
  return value === null || (isRecord(value) && canonicalUuid(value.operation_id) && positiveInteger(value.expected_revision)
    && typeof value.branch === "string" && value.branch.length > 0);
}
export function currentBranch(binding: Record<string, unknown>): string | null {
  return isRecord(binding.publication) && typeof binding.publication.target === "string"
    ? binding.publication.target.replace(/^refs\/heads\//, "") : null;
}
const readable: Record<string, string> = {
  project_not_paused: "The project is not paused. Pause it before changing branch.",
  live_attempts: "Running or offered attempts must finish before changing branch.",
  pending_deliveries: "Results are awaiting delivery. Let delivery finish before changing branch.",
  branch_not_found: "The branch was not found on the remote. Push it, then submit a new change.",
};
function reasons(body: unknown, fallback?: string): string[] {
  if (!isRecord(body)) return [fallback ?? "AQ refused the branch change. Refresh the project and try again."];
  const result: string[] = [];
  if (typeof body.message === "string") result.push(body.message);
  if (isRecord(body.refusal)) {
    const refusal = body.refusal;
    if (typeof refusal.code === "string") result.push(readable[refusal.code] ?? refusal.code.replaceAll("_", " "));
    if (typeof refusal.message === "string") result.push(refusal.message);
  }
  if (Array.isArray(body.blockers)) for (const blocker of body.blockers) {
    if (!isRecord(blocker) || typeof blocker.code !== "string") continue;
    const count = typeof blocker.count === "number" ? ` (${blocker.count})` : "";
    const ids = Array.isArray(blocker.ids) ? blocker.ids.filter((id): id is string => typeof id === "string") : [];
    result.push(`${readable[blocker.code] ?? blocker.code.replaceAll("_", " ")}${count}${ids.length ? `: ${ids.join(", ")}` : ""}`);
  }
  return result.length ? result : [fallback ?? (typeof body.error === "string" ? body.error.replaceAll("_", " ") : "AQ refused the branch change. Refresh the project and try again.")];
}
export async function changeProjectBranch(id: string, request: BranchRequest): Promise<BranchResult> {
  try {
    const raw = await apiSend<unknown>("POST", `/api/projects/${id}/branch`, request, AbortSignal.timeout(8000));
    if (!isRecord(raw) || raw.operation_id !== request.operation_id || raw.project_id !== id
      || !positiveInteger(raw.revision) || !positiveInteger(raw.repository_binding_generation)
      || raw.branch !== request.branch || raw.target !== `refs/heads/${request.branch}`
      || !["changed", "unchanged"].includes(String(raw.disposition))) return { kind: "unknown" };
    return { kind: "confirmed", branch: raw.branch };
  } catch (error) {
    if (error instanceof ApiError && error.kind === "http" && !error.effectUnknown && error.status && error.status >= 400 && error.status < 500) {
      return { kind: "refused", reasons: reasons(error.body, error.serverMessage ?? (error.status === 403 ? "Only the owner can change a project's branch." : undefined)) };
    }
    return { kind: "unknown" };
  }
}
