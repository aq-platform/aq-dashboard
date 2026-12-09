import { apiSend, ApiError } from "../../api/client";
import { isRecord } from "../../api/adapters/contract";

/**
 * project.delete (aq-server 7c1f0e52, PR #518): the owner removes a disabled project from AQ. The GitHub repository
 * is never deleted. Grant `project.admin`; the dashboard shows the action only when the bootstrap advertises the
 * `project.delete@1` capability.
 *
 * No schema for this command is vendored in this repository, so this adapter is the single place that knows its
 * transport (`POST /api/v1/commands/project.delete`), its parameters (project ID, operation ID, expected revision and
 * reason) and its typed refusal blockers (`project_enabled`, `live_attempts`, `held_attempts`, `pending_deliveries`,
 * `open_operations`, or any other code the server names). Blockers are shown verbatim.
 */
export const PROJECT_DELETE_CAPABILITY = "project.delete";
export const PROJECT_DELETE_PATH = "/api/v1/commands/project.delete";
export const PROJECT_DELETE_REASON_BYTES = 1024;

export type ProjectDeleteRequest = Readonly<{ project_id: string; operation_id: string; expected_revision: number; reason: string }>;
export type ProjectDeleteBlocker = { code: string; detail: string | null };
export type ProjectDeleteResult =
  | { kind: "deleted" }
  /** AQ refused before taking effect. `blockers` are the server's typed blockers, possibly empty. */
  | { kind: "refused"; status: number | null; message: string | null; blockers: ProjectDeleteBlocker[] }
  /** The request may or may not have taken effect (transport failure, 5xx or an unreadable answer). */
  | { kind: "unknown" };

export function projectDeleteRequest(projectId: string, revision: number, reason: string): ProjectDeleteRequest {
  return Object.freeze({ project_id: projectId, operation_id: crypto.randomUUID(), expected_revision: revision, reason: reason.trim() });
}

const code = (value: unknown) => typeof value === "string" && /^[A-Za-z][\w.:-]{0,127}$/.test(value) ? value : null;
const text = (value: unknown) => typeof value === "string" && value.trim() && value.length <= 2000 ? value.trim() : null;

function blockerDetail(raw: Record<string, unknown>) {
  const message = text(raw.message) ?? text(raw.detail) ?? text(raw.description);
  const count = typeof raw.count === "number" && Number.isSafeInteger(raw.count) ? `${raw.count}` : null;
  if (message && count) return `${message} (${count})`;
  return message ?? count;
}

function blocker(raw: unknown): ProjectDeleteBlocker | null {
  if (typeof raw === "string") return code(raw) ? { code: raw, detail: null } : null;
  if (!isRecord(raw)) return null;
  const name = code(raw.code) ?? code(raw.kind) ?? code(raw.type) ?? code(raw.blocker) ?? code(raw.reason);
  return name ? { code: name, detail: blockerDetail(raw) } : null;
}

/** The first `blockers` list found in the body, its `data`, `details` or `error` member (bounded to 32 entries). */
function blockersOf(raw: unknown): ProjectDeleteBlocker[] | null {
  if (!isRecord(raw)) return null;
  for (const holder of [raw, raw.data, raw.details, raw.error]) {
    if (isRecord(holder) && Array.isArray(holder.blockers)) {
      return holder.blockers.slice(0, 32).map(blocker).filter((b): b is ProjectDeleteBlocker => b !== null);
    }
  }
  return null;
}

function confirmed(raw: unknown, request: ProjectDeleteRequest) {
  const body = isRecord(raw) && isRecord(raw.data) ? raw.data : raw;
  if (!isRecord(body) || blockersOf(raw)?.length) return false;
  if (body.operation_id !== undefined && body.operation_id !== request.operation_id) return false;
  if (body.project_id !== undefined && body.project_id !== request.project_id) return false;
  const status = body.status ?? body.outcome ?? body.disposition;
  return status === undefined || status === "deleted" || status === "confirmed";
}

function refusal(error: ApiError): ProjectDeleteResult {
  const status = error.status ?? null;
  if (error.effectUnknown || error.kind !== "http" || status === null || status >= 500) return { kind: "unknown" };
  const blockers = blockersOf(error.body) ?? blockersOf(error.envelope) ?? [];
  return { kind: "refused", status, message: text(error.serverMessage), blockers };
}

/** Sends the frozen request; resending the same request object retries the same operation. */
export async function deleteProject(request: ProjectDeleteRequest): Promise<ProjectDeleteResult> {
  try {
    const raw = await apiSend<unknown>("POST", PROJECT_DELETE_PATH, { params: request }, AbortSignal.timeout(8000));
    return confirmed(raw, request) ? { kind: "deleted" } : { kind: "unknown" };
  } catch (error) {
    if (error instanceof ApiError) return refusal(error);
    if (error instanceof DOMException) return { kind: "unknown" };
    throw error;
  }
}

export function refusalSummary(result: Extract<ProjectDeleteResult, { kind: "refused" }>) {
  if (result.status === 401 || result.status === 403) return result.message ?? "AQ refused: you are not allowed to delete this project.";
  if (result.blockers.length) return "AQ refused to delete the project. Resolve these blockers first:";
  return result.message ?? `AQ refused to delete the project${result.status ? ` (HTTP ${result.status})` : ""}.`;
}
