import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { X } from "lucide-react";
import {
  formatPercent, LABEL_PREFIX_PARAM, LABEL_PROGRESS_LIMIT, labelParam, OPEN_ONLY_PARAM, PROGRESS_STATES,
  withLabel, type LabelDocument, type LabelGroup, type ProgressState, type StateTotals,
} from "../../api/adapters/labelProgress";
import { useLatestSearchParams } from "../../app/useLatestSearchParams";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { ActionButton, Panel } from "../../components/layout/Workspace";
import { PageHeader } from "../../components/layout/PageHeader";
import { useLabelProgress } from "./labelProgress";
import { useLabelEta } from "./useLabelEta";
import { formatEta, MIN_ETA_SAMPLES, type LabelEta } from "./labelEta";
import styles from "./LabelProgress.module.css";

const STATE_LABEL: Record<ProgressState, string> = { draft: "Draft", active: "Active", completed: "Completed", canceled: "Canceled" };
export const LABEL_PROGRESS_ROUTE = "/work/labels";

/** Sum of the server's non-canceled totals: the denominator the server's percentage uses. */
const nonCanceled = (totals: StateTotals) => totals.draft + totals.active + totals.completed;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One accessible progress bar for a server percentage; null means a zero denominator, never 0%. */
function ProgressMeter({ name, value, detail, empty }: { name: string; value: number | null; detail: string; empty: string }) {
  const shown = value === null ? null : formatPercent(value);
  return <div className={styles.stat}>
    <div className={styles.statHead}><span>{name}</span><strong>{shown ?? "—"}</strong></div>
    <div className={styles.bar} role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={value ?? undefined} aria-valuetext={shown ? `${shown}, ${detail}` : empty}>
      {value !== null && <span className={styles.fill} style={{ inlineSize: `${value}%` }}/>}
    </div>
    <span className={styles.meta}>{shown ? detail : empty}</span>
  </div>;
}

function GroupMeters({ group, name }: { group: LabelGroup; name?: string }) {
  const { task_counts: counts, story_points: points, percent_complete: percent } = group;
  const prefix = name ? `${name}: ` : "";
  return <>
    <ProgressMeter name={`${prefix}complete by tasks`} value={percent.by_count}
      detail={`${counts.completed} of ${plural(nonCanceled(counts), "task")} completed`} empty="No open or completed tasks"/>
    <ProgressMeter name={`${prefix}complete by points`} value={percent.by_points}
      detail={`${points.completed} of ${plural(nonCanceled(points), "point")} done`} empty="No estimated open or completed tasks"/>
  </>;
}

function StateTable({ group }: { group: LabelGroup }) {
  return <table className={styles.states}>
    <caption className="visually-hidden">Tasks and story points by state</caption>
    <thead><tr><th scope="col">State</th><th scope="col">Tasks</th><th scope="col">Points</th></tr></thead>
    <tbody>{PROGRESS_STATES.map(state => <tr key={state} data-state={state}>
      <th scope="row">{STATE_LABEL[state]}</th><td>{group.task_counts[state]}</td><td>{group.story_points[state]}</td>
    </tr>)}</tbody>
  </table>;
}

export type ProjectForWorkspace = (workspace: string) => string | undefined;

function DocumentLinks({ group, projectFor }: { group: LabelGroup; projectFor: ProjectForWorkspace }) {
  const { documents, document_count: total, documents_truncated: truncated } = group;
  const link = (document: LabelDocument) => {
    const project = projectFor(document.workspace_id);
    if (!project) return <>{document.title} <span className={styles.meta}>Project not loaded on this page</span></>;
    return <Link to={{ pathname: `/knowledge/${encodeURIComponent(document.id)}`, search: `?scope=project:${project}` }}>{document.title}</Link>;
  };
  return <section aria-label="Labelled documents">
    <h3 className={styles.meta}>Documents</h3>
    {total === 0 ? <p className={styles.meta}>No documents carry this label.</p> : <ul className={styles.documents}>
      {documents.map(document => <li key={document.id}>{link(document)}</li>)}
    </ul>}
    {truncated && <p className={styles.meta}>Showing {documents.length} of {plural(total, "document")}.</p>}
  </section>;
}

function unavailableNote(count: number) {
  return count > 0 && <p role="status" className={styles.meta}>Label progress is unavailable for {plural(count, "project")}.</p>;
}

function etaText(eta: LabelEta | undefined, project: string | undefined, error: boolean) {
  if (!project) return "ETA: not enough data — select a project";
  if (error) return "ETA unavailable";
  if (!eta) return "ETA: loading…";
  if (eta.kind === "done") return "ETA: 0 — all done";
  if (eta.kind === "insufficient") return "ETA: not enough data";
  return `ETA: about ${formatEta(eta.seconds)} remaining`;
}

function EtaBasis({ eta }: { eta: LabelEta }) {
  if (eta.kind === "done") return <p className={styles.meta}>No draft or active tasks remain; completed and canceled tasks are excluded.</p>;
  if (eta.kind === "insufficient") return <p className={styles.meta}>At least {MIN_ETA_SAMPLES} completed tasks with points and positive measured duration are needed in this label or project.</p>;
  return <p className={styles.meta}>
    Based on {eta.sampleCount} completed tasks · {eta.from.slice(0, 10)}–{eta.to.slice(0, 10)} UTC · {eta.source === "label" ? "same label and project" : "project-wide fallback"}.
    {" "}Elapsed work from first active to final completion; not a calendar deadline.
    {eta.unestimatedTasks > 0 && <> Assumes {eta.assumedPoints} points each for {plural(eta.unestimatedTasks, "remaining unestimated task")} (historical median).</>}
  </p>;
}

/** Server-supplied totals for the exact label applied to Work. */
export function LabelSummary({ label, q, project, projectFor }: {
  label: string | null; q: string; project?: string; projectFor?: ProjectForWorkspace;
}) {
  const term = label ?? labelParam(q);
  const progress = useLabelProgress(term ? { label: term, project_id: project } : null);
  const group = progress.data?.groups[0];
  const eta = useLabelEta(project, group ? term : null);
  const refresh = () => { void progress.refetch(); if (project && group) void eta.refetch(); };
  if (!term || (!label && !group)) return null;
  const counts = group?.task_counts;
  return <section className={styles.summary} aria-label={`Label ${term}`}>
    <details key={term} open={!group}>
      <summary><span className={styles.labelName}>{term}</span>
        {counts && <> · {counts.completed} of {plural(nonCanceled(counts), "task")} completed</>}
        {group && group.percent_complete.by_points !== null && <> · <span className={styles.completedPoints}>{formatPercent(group.percent_complete.by_points)} of points</span></>}
        {group && <> · <span>{etaText(eta.data, project, eta.isError)}</span></>}
      </summary>
      {!progress.data ? <QueryStatus status={progress.isError ? "error" : "pending"} error={progress.error} label="label progress" subject="collection" onRetry={refresh}/>
      : !group ? <p>No live tasks or documents in available projects carry this label.</p> : <>
        <div className={styles.stats}><GroupMeters group={group}/></div>
        <StateTable group={group}/>
        <p className={styles.meta}>{plural(group.unestimated_tasks, "unestimated task")}</p>
        <DocumentLinks group={group} projectFor={projectFor ?? (() => project)}/>
        <ActionButton disabled={progress.isFetching} onClick={refresh}>Refresh progress</ActionButton>
      </>}
    </details>
    {group && project && (eta.isError
      ? <QueryStatus status="error" error={eta.error} label="label time estimate" subject="collection" retryLabel="label time estimate" onRetry={() => void eta.refetch()}/>
      : eta.data && <EtaBasis eta={eta.data}/>)}
    {progress.data && unavailableNote(progress.data.unavailable_projects)}
  </section>;
}

/**
 * Gate for a label-filtered list: rows appear only after the server answered the label read, so an older
 * backend that ignores `label` shows its read problem rather than an unfiltered list.
 */
export function LabelGate({ label, project, children }: { label: string | null; project?: string; children: ReactNode }) {
  const progress = useLabelProgress(label ? { label, project_id: project } : null);
  if (!label || progress.data) return children;
  return <QueryStatus status={progress.isError ? "error" : "pending"} error={progress.error} label="tasks with this label" subject="collection" onRetry={() => void progress.refetch()}/>;
}

/** Labels as links that apply the exact label filter to Work. */
export function LabelChips({ labels, search, current, max, className }: {
  labels: string[]; search: string | URLSearchParams; current?: string | null; max?: number; className?: string;
}) {
  const shown = labels.filter(label => labelParam(label)).slice(0, max);
  if (!shown.length) return null;
  return <ul className={[styles.chips, className].filter(Boolean).join(" ")} aria-label="Labels" title={labels.join(", ")}>
    {shown.map(label => <li key={label}><Link className={styles.chip} to={{ search: withLabel(search, label) }}
      aria-current={label === current || undefined} aria-label={`Filter by label ${label}`}>{label}</Link></li>)}
  </ul>;
}

export const rowChipStyles = { list: styles.rowChips, item: styles.labelled, inspector: styles.inspectorChips };

/** Only combined links need an independent clear control for their label. */
export function LabelToolbar({ label, onClear }: { label: string; onClear(): void }) {
  return <div className={styles.active} role="group" aria-label="Label filter">
    <span title={label}>Label: {label}</span>
    <button type="button" className={styles.clear} aria-label={`Clear label filter ${label}`} onClick={onClear}><X size={16} aria-hidden/></button>
  </div>;
}

function workLink(label: string, scope: string | null) {
  const params = new URLSearchParams(scope ? { scope } : {});
  params.set("view", "list");
  return { pathname: "/work", search: withLabel(params, label) };
}

function GroupRow({ group, scope }: { group: LabelGroup; scope: string | null }) {
  const { task_counts: c, story_points: p } = group;
  return <li className={styles.group}>
    <h3><Link className={styles.labelName} to={workLink(group.label, scope)} aria-label={`Open Work filtered by ${group.label}`}>{group.label}</Link></h3>
    <GroupMeters group={group} name={group.label}/>
    <p className={styles.counts}>
      Tasks: {c.draft} draft, {c.active} active, {c.completed} completed, {c.canceled} canceled.{" "}
      Points: {p.draft} draft, {p.active} active, {p.completed} completed, {p.canceled} canceled.{" "}
      {plural(group.unestimated_tasks, "unestimated task")}. {plural(group.document_count, "document")}.
    </p>
  </li>;
}

function PrefixResults({ prefix, openOnly, scope }: { prefix: string; openOnly: boolean; scope: string | null }) {
  const progress = useLabelProgress({ label_prefix: prefix, open_only: openOnly, limit: LABEL_PROGRESS_LIMIT });
  const refresh = () => void progress.refetch();
  const data = progress.data;
  return <Panel title={data ? plural(data.groups.length, "label") : "Labels"}
    actions={<ActionButton disabled={progress.isFetching} onClick={refresh}>Refresh progress</ActionButton>}>
    {!data ? <QueryStatus status={progress.isError ? "error" : "pending"} error={progress.error} label="label progress" subject="collection" onRetry={refresh}/> : <>
      {data.groups.length === 0 ? <p>{openOnly ? "No label with this prefix has open tasks." : "No labels match this prefix."}</p>
        : <ul className={styles.groups} aria-label="Label progress">{data.groups.map(group => <GroupRow key={group.label} group={group} scope={scope}/>)}</ul>}
      {data.has_more && <p role="status" className={styles.meta}>More labels match this prefix. Narrow the prefix to see them.</p>}
      {unavailableNote(data.unavailable_projects)}
    </>}
  </Panel>;
}

/** Progress for every label that starts with a prefix (a parameter, e.g. `group:`), one row per label. */
export function LabelProgressPage() {
  const [params, setParams] = useLatestSearchParams();
  const raw = params.get(LABEL_PREFIX_PARAM) ?? "";
  const prefix = labelParam(raw);
  const openOnly = params.get(OPEN_ONLY_PARAM) === "1";
  const scope = params.get("scope");
  const [draft, setDraft] = useState(raw);
  useEffect(() => setDraft(raw), [raw]);
  const update = (key: string, value: string) => setParams(old => {
    const next = new URLSearchParams(old);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  });
  return <div className={styles.page}>
    <PageHeader title="Label progress"/>
    <div className={styles.filters}>
      <form role="search" aria-label="Label prefix" className={styles.filters} onSubmit={event => { event.preventDefault(); update(LABEL_PREFIX_PARAM, draft); }}>
        <label>Label prefix
          <input type="search" name={LABEL_PREFIX_PARAM} value={draft} maxLength={128} placeholder="group:" onChange={event => setDraft(event.target.value)}/>
        </label>
        <ActionButton type="submit">Show progress</ActionButton>
      </form>
      <label className={styles.toggle}><input type="checkbox" checked={openOnly} onChange={event => update(OPEN_ONLY_PARAM, event.target.checked ? "1" : "")}/>Only labels with open tasks</label>
      <Link className={styles.toolLink} to={{ pathname: "/work", search: scope ? `?${new URLSearchParams({ scope, view: "list" })}` : "?view=list" }}>Back to Work</Link>
    </div>
    {prefix ? <PrefixResults prefix={prefix} openOnly={openOnly} scope={scope}/>
      : <Panel title="Labels"><p>{raw ? "Enter a prefix of 1 to 128 bytes without control characters." : "Enter a label prefix, such as group:, to compare progress across labels."}</p></Panel>}
  </div>;
}

