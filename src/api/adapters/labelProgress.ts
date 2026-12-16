import { ContractError, isRecord } from "./contract";
import { validGraphId } from "./humanGraph";

/**
 * Owner-only label progress read (`human-work-label-progress-1`), published by AQ Server #572 at
 * ec2f4a7e8543 (protocol/human-graph/v1). Everything wire-specific about label filtering lives here so a
 * revision of the published Server contract changes one module. Labels are opaque strings.
 */
export const LABEL_PROGRESS_CONTRACT = "human-work-label-progress-1";
export const LABEL_PROGRESS_PATH = "/api/human/work/label-progress";
/** Server bound for `limit` is 1–100 groups. */
export const LABEL_PROGRESS_LIMIT = 100;
/** URL and request parameter names: `?label=` on Work lists, `?label_prefix=&open_only=true` on the progress view. */
export const LABEL_PARAM = "label";
export const LABEL_PREFIX_PARAM = "label_prefix";
export const OPEN_ONLY_PARAM = "open_only";

export const PROGRESS_STATES = ["draft", "active", "completed", "canceled"] as const;
export type ProgressState = typeof PROGRESS_STATES[number];
export type StateTotals = Record<ProgressState, number>;
export type LabelDocument = { id: string; workspace_id: string; title: string; content_type: string | null };
export type LabelGroup = {
  label: string;
  task_counts: StateTotals;
  story_points: StateTotals;
  unestimated_tasks: number;
  document_count: number;
  documents: LabelDocument[];
  documents_truncated: boolean;
  /** Server-computed 100 * completed / non-canceled total, or null for a zero denominator. Never computed here. */
  percent_complete: { by_count: number | null; by_points: number | null };
};
export type LabelProgress = { groups: LabelGroup[]; has_more: boolean; unavailable_projects: number };
export type LabelProgressRequest =
  | { label: string; label_prefix?: undefined; open_only?: boolean; limit?: number; project_id?: string }
  | { label?: undefined; label_prefix: string; open_only?: boolean; limit?: number; project_id?: string };

const MAX_LABEL_BYTES = 128;
const encoder = new TextEncoder();

/** A label filter is 1–128 UTF-8 bytes without control characters; anything else is not sent. */
export function validLabel(value: unknown): value is string {
  if (typeof value !== "string" || !value) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(value)) return false;
  return encoder.encode(value).length <= MAX_LABEL_BYTES;
}

/** The valid label named by a URL parameter, or null. Exact: no trimming or case folding. */
export function labelParam(value: string | null): string | null {
  return validLabel(value) ? value : null;
}

export function labelProgressSearch(request: LabelProgressRequest): URLSearchParams {
  const search = new URLSearchParams();
  if (request.label !== undefined) search.set(LABEL_PARAM, request.label);
  else search.set(LABEL_PREFIX_PARAM, request.label_prefix);
  if (request.project_id) search.set("project_id", request.project_id);
  if (request.open_only) search.set(OPEN_ONLY_PARAM, "true");
  if (request.limit !== undefined) search.set("limit", String(request.limit));
  return search;
}

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new ContractError(`Invalid label progress ${what}`);
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function totals(value: unknown, what: string): StateTotals {
  check(isRecord(value), what);
  for (const state of PROGRESS_STATES) check(count(value[state]), `${what}.${state}`);
  return { draft: value.draft as number, active: value.active as number, completed: value.completed as number, canceled: value.canceled as number };
}

function percent(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100);
}

function adaptDocument(value: unknown): LabelDocument {
  check(isRecord(value) && validGraphId(value.id) && validGraphId(value.workspace_id), "document");
  check(typeof value.title === "string" && value.title.trim() && value.title.length <= 1024, "document title");
  check(value.content_type === null || (typeof value.content_type === "string" && value.content_type.length <= 128), "document content type");
  return { id: value.id, workspace_id: value.workspace_id, title: value.title, content_type: value.content_type };
}

function adaptGroup(value: unknown): LabelGroup {
  check(isRecord(value) && validLabel(value.label), "group label");
  check(count(value.unestimated_tasks) && count(value.document_count), "group counts");
  check(Array.isArray(value.documents) && value.documents.length <= value.document_count, "documents");
  check(typeof value.documents_truncated === "boolean", "documents_truncated");
  check(value.documents_truncated || value.documents.length === value.document_count, "document truncation");
  const documents = value.documents.map(adaptDocument);
  check(new Set(documents.map(document => document.id)).size === documents.length, "duplicate document");
  const progress = value.percent_complete;
  check(isRecord(progress) && percent(progress.by_count) && percent(progress.by_points), "percent_complete");
  return {
    label: value.label,
    task_counts: totals(value.task_counts, "task_counts"),
    story_points: totals(value.story_points, "story_points"),
    unestimated_tasks: value.unestimated_tasks,
    document_count: value.document_count,
    documents,
    documents_truncated: value.documents_truncated,
    percent_complete: { by_count: progress.by_count, by_points: progress.by_points },
  };
}

/** Validates a response against the request it answers: an exact read returns only that label, a prefix read only matches. */
export function adaptLabelProgress(raw: unknown, request: LabelProgressRequest): LabelProgress {
  check(isRecord(raw) && raw.contract === LABEL_PROGRESS_CONTRACT, "contract");
  check(Array.isArray(raw.groups) && raw.groups.length <= LABEL_PROGRESS_LIMIT, "groups");
  check(typeof raw.has_more === "boolean", "has_more");
  check(count(raw.unavailable_projects), "unavailable_projects");
  const groups = raw.groups.map(adaptGroup);
  check(new Set(groups.map(group => group.label)).size === groups.length, "duplicate group");
  for (const { label } of groups) {
    check(request.label !== undefined ? label === request.label : label.startsWith(request.label_prefix), "group outside the request");
  }
  if (request.limit !== undefined) check(groups.length <= request.limit, "group count");
  return { groups, has_more: raw.has_more, unavailable_projects: raw.unavailable_projects };
}

/** Presentation only: the server's percentage rounded to one decimal place. */
export function formatPercent(value: number): string {
  return `${new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(value)}%`;
}

/** Work URL for a label: keeps scope, view, selection and existing filters. */
export function withLabel(search: string | URLSearchParams, label: string): string {
  const params = new URLSearchParams(search);
  params.set(LABEL_PARAM, label);
  params.delete("cursor");
  if (params.get("q")?.startsWith("label:")) params.delete("q");
  return `?${params}`;
}
