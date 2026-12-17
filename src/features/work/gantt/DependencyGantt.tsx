import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { validGraphId } from "../../../api/adapters/humanGraph";
import { useProjects, useProjectsCapability } from "../../../app/useProjects";
import { ActionButton } from "../../../components/layout/Workspace";
import { QueryStatus } from "../../../components/QueryStatus/QueryStatus";
import { RetainedNotice } from "../../../components/QueryStatus/RetainedNotice";
import { GanttCanvas, type MoreTasks } from "./GanttCanvas";
import { GANTT_PROJECT_BATCH, useGanttProjects, type GanttProject } from "./ganttData";
import { workStateFilter } from "../labels";
import { taskSearch } from "../taskSearch";
import { layoutGantt, type PositionedTask } from "./ganttLayout";
import { useProjectExpansion, useRunningGanttProjects } from "./projectExpansion";
import styles from "./Gantt.module.css";

export function ganttTaskTarget(project: string, id: string, search = "", keepAllProjects = false) {
  const params = new URLSearchParams(search);
  if (keepAllProjects) params.set("taskProject", project);
  else {
    params.set("scope", `project:${project}`);
    params.delete("taskProject");
  }
  params.set("view", "gantt");
  for (const key of ["root", "focus", "revision"]) params.delete(key);
  return { pathname: `/work/${encodeURIComponent(id)}`, search: `?${params}` };
}

/**
 * `focusRunning` (Overview) shows running tasks only by default; a "Show held work" toggle brings
 * held, waiting and queued tasks back below the running ones.
 */
export function DependencyGantt({ project, selected, compact = false, search = "", focused = false, runningProjects = [], showOffline = true, focusRunning = false }: {
  project?: string; selected?: string; compact?: boolean; search?: string; focused?: boolean; runningProjects?: string[]; showOffline?: boolean;
  focusRunning?: boolean;
}) {
  if (project) return <ProjectTracks projects={[{ id: project, label: project }]} {...{ selected, compact, search, focused, showOffline, focusRunning }} />;
  return <AllProjectTracks {...{ compact, selected, search, focused, runningProjects, showOffline, focusRunning }} />;
}

/**
 * Running work only: tasks an unfinished attempt holds. Held, waiting and queued tasks leave the
 * tracks, and a project without running work drops out unless its task list has more to load.
 */
export function runningOnly(snapshots: GanttSnapshot[]): GanttSnapshot[] {
  return snapshots.flatMap(snapshot => {
    const tasks = snapshot.tasks.filter(task => task.status === "running");
    if (!tasks.length && !snapshot.continuation) return [];
    const ids = new Set(tasks.map(task => task.id));
    return [{
      ...snapshot, tasks,
      dependencies: snapshot.dependencies.filter(edge => ids.has(edge.source) && ids.has(edge.target)),
      cross: snapshot.cross?.filter(edge => ids.has(edge.task_id)),
    }];
  });
}

function prioritizeProjects(valid: GanttProject[], runningProjects: string[]) {
  const running = new Set(runningProjects);
  return [...valid.filter(project => running.has(project.id)), ...valid.filter(project => !running.has(project.id))];
}

/** The next batch of projects for the All projects tracks. */
type MoreProjects = { remaining: number; load: () => void };

/**
 * Loads the next batch when it scrolls into view at the end of the tracks, once the
 * loaded projects have settled. It stays a visible button for keyboard and touch users.
 *
 * The button is observed only while the loaded projects are settled. Projects arrive one at a time,
 * and while only some have arrived the short tracks leave the button in view. An observation made
 * then must not load more after the rest arrive and push the button out of view. Observing again
 * once settled gives a fresh first observation of the final layout.
 */
export function LoadMoreProjects({ more, busy }: { more: MoreProjects; busy: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const { load, remaining } = more;
  useEffect(() => {
    const target = button.current;
    if (busy || !target || typeof IntersectionObserver === "undefined") return;
    let loaded = false;
    const observer = new IntersectionObserver(entries => {
      if (loaded || !entries.some(entry => entry.isIntersecting)) return;
      // One batch per observation: the next batch observes again once it settles.
      loaded = true;
      observer.disconnect();
      load();
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [busy, load, remaining]);
  return <div className={styles.loadMore}>
    <ActionButton ref={button} disabled={busy} onClick={load} data-gantt-load-projects>
      {busy ? "Loading projects…" : `Load more projects (${remaining} more)`}
    </ActionButton>
  </div>;
}

function AllProjectTracks({ compact, selected, search, focused, runningProjects, showOffline, focusRunning }: {
  compact: boolean; selected?: string; search: string; focused: boolean; runningProjects: string[]; showOffline: boolean; focusRunning: boolean;
}) {
  const running = useRunningGanttProjects();
  const capability = useProjectsCapability();
  const projects = useProjects();
  const [shown, setShown] = useState(GANTT_PROJECT_BATCH);
  const loadMore = useCallback(() => setShown(count => count + GANTT_PROJECT_BATCH), []);
  if (!capability.enabled) return <p className={styles.message}>Choose a project to view its dependency tracks.</p>;
  if (!projects.data) return <QueryStatus status={projects.isError ? "error" : "pending"} error={projects.error}
    label="projects" onRetry={() => void projects.refetch()} />;
  const valid = [...new Map(projects.data.view.filter(project => validGraphId(project.id)).map(project => [project.id, project])).values()];
  if (!valid.length) return <p className={styles.message}>{projects.data.view.length ? "Dependency tracks are unavailable for these projects." : "No projects are available."}</p>;
  // Only loaded projects are read and polled; the rest wait until the tracks scroll to their end.
  const ordered = prioritizeProjects(valid, runningProjects);
  const loaded = ordered.slice(0, shown);
  const remaining = ordered.length - loaded.length;
  return <>
    <RetainedNotice query={projects} showOffline={false} />
    {remaining > 0 && <p className={styles.message}>Showing {loaded.length} of {ordered.length} projects. Scroll to the end of the tracks to load more.</p>}
<<<<<<< HEAD
    <ProjectTracks projects={loaded} grouped defaultExpanded={running} moreProjects={remaining > 0 ? { remaining, load: loadMore } : undefined}
      {...{ compact, selected, search, focused, showOffline }} />
=======
    <ProjectTracks projects={loaded} grouped moreProjects={remaining > 0 ? { remaining, load: loadMore } : undefined}
      {...{ compact, selected, search, focused, showOffline, focusRunning }} />
>>>>>>> refs/remotes/central/main
  </>;
}

type ProjectQueries = ReturnType<typeof useGanttProjects>;

/** The previous list while it holds the same snapshots, so memoized layout survives a re-render. */
function useSameItems<T>(snapshots: T[], equal: (a: T, b: T) => boolean = Object.is) {
  const [kept, keep] = useState(snapshots);
  const same = kept.length === snapshots.length && kept.every((snapshot, index) => equal(snapshot, snapshots[index]!));
  if (!same) keep(snapshots);
  return same ? kept : snapshots;
}

function trackStatus(queries: ProjectQueries, projects: GanttProject[]) {
  const available = queries.flatMap(query => query.data ?? []);
  const pending = queries.some(query => query.isPending);
  const error = queries.find(query => query.isError);
  const missing = projects.filter((_, index) => queries[index]!.isError && !queries[index]!.data);
  const waiting = projects.filter((_, index) => queries[index]!.isPending || (queries[index]!.isFetching && !queries[index]!.isFetchedAfterMount));
  const partial = available.filter(snapshot => snapshot.partial);
  const loaded = queries.filter(query => query.data);
  const retained = loaded.find(query => query.isError) ?? loaded[0];
  return { available, pending, error, missing, waiting, partial, retained, incomplete: Boolean(error || partial.length) };
}

type TrackStatus = ReturnType<typeof trackStatus>;

function TrackMessage({ show, children }: { show: boolean; children: ReactNode }) {
  return show ? <p className={styles.message} role="status">{children}</p> : null;
}

function TrackNotices({ status, grouped, showOffline }: { status: TrackStatus; grouped: boolean; showOffline: boolean }) {
  const { retained, pending, missing, waiting, partial } = status;
  return <>
    {retained && <RetainedNotice query={retained} showOffline={showOffline} />}
    <TrackMessage show={pending}>{grouped ? `Loading dependency tracks for ${waiting.map(p => p.label).join(", ")}…` : "Loading more dependency tracks…"}</TrackMessage>
    <TrackMessage show={missing.length > 0}>Tracks unavailable for {missing.map(m => m.label).join(", ")}.</TrackMessage>
    <TrackMessage show={partial.length > 0}>{grouped ? `Partial dependency coverage for ${partial.map(s => s.project.label).join(", ")}.` : "Some tasks or dependencies are unavailable in this view."}</TrackMessage>
  </>;
}

function emptyTracks(status: TrackStatus, filter: string, runningFocus: boolean) {
  if (filter) return "No matching tasks in these tracks.";
  if (runningFocus) return "No tasks are running in these tracks.";
  if (status.incomplete) return "No unfinished tasks in the available tracks.";
  return "No unfinished tasks.";
}

type TracksProps = {
  projects: GanttProject[]; grouped?: boolean; selected?: string; compact: boolean; search: string; focused: boolean; showOffline: boolean;
<<<<<<< HEAD
  moreProjects?: MoreProjects; defaultExpanded?: ReadonlySet<string>;
=======
  moreProjects?: MoreProjects; focusRunning?: boolean;
>>>>>>> refs/remotes/central/main
};

function ProjectTracks(props: TracksProps) {
  const { projects, moreProjects, grouped = false } = props;
  const expansion = useProjectExpansion(props.defaultExpanded ?? new Set<string>());
  const expandedProjects = grouped ? projects.filter(project => expansion.expanded(project.id)) : projects;
  // Task batches loaded per project (default 1); a partial project continues from its list cursor.
  const [batches, setBatches] = useState<Record<string, number>>({});
  const params = new URLSearchParams(props.search);
  const queries = useGanttProjects(expandedProjects, batches, { ...taskSearch(params), state: workStateFilter(params.get("state")) });
  const status = trackStatus(queries, expandedProjects);
  const moreTasks: MoreTasks = {
    load: project => setBatches(current => ({ ...current, [project]: (current[project] ?? 1) + 1 })),
    loading: project => Boolean(queries[expandedProjects.findIndex(p => p.id === project)]?.isPlaceholderData),
  };
  const { available, pending, error } = status;
  const retry = () => queries.forEach(query => void query.refetch());
  const footer = moreProjects && <LoadMoreProjects more={moreProjects} busy={pending} />;
  if (!grouped && !available.length) return <>
    <QueryStatus status={pending ? "pending" : "error"} error={error?.error} label="dependency tracks" onRetry={retry} />
    {!pending && footer}
  </>;

  return <AvailableTracks {...props} status={status} moreTasks={moreTasks} footer={footer} expansion={expansion} />;
}

function fullViewLink(props: TracksProps) {
  if (!props.compact) return undefined;
  const project = props.grouped ? undefined : props.projects[0]?.id;
  return <Link className={styles.openGantt} to={{ pathname: "/work", search: projectGanttSearch(project) }}>Open Gantt →</Link>;
}

<<<<<<< HEAD
function AvailableTracks(props: TracksProps & { status: TrackStatus; moreTasks: MoreTasks; footer: ReactNode; expansion: ReturnType<typeof useProjectExpansion> }) {
  const { grouped = false, selected, compact, search, focused, showOffline, status, moreTasks, footer, expansion } = props;
  const { available, pending } = status;
=======
function AvailableTracks(props: TracksProps & { status: TrackStatus; moreTasks: MoreTasks; footer: ReactNode }) {
  const { grouped = false, selected, compact, search, focused, showOffline, status, moreTasks, footer, focusRunning = false } = props;
  const [showHeld, setShowHeld] = useState(false);
  const { pending } = status;
  const runningFocus = focusRunning && !showHeld;
>>>>>>> refs/remotes/central/main
  const fullView = fullViewLink(props);
  const selectedProject = grouped && new URLSearchParams(search).get("taskProject");
  const selectedKey = selectedProject && selected ? `${selectedProject}/${selected}` : selected;
  const { q, label } = taskSearch(new URLSearchParams(search));
  const filter = (q || label || "").toLowerCase();
  // Polls re-render the tracks; unchanged snapshots keep the same layout and link targets, so the
  // canvas's memoized rows do not re-render.
<<<<<<< HEAD
  const snapshots = useSameItems(available);
  const projectRows = useSameItems(grouped ? props.projects.map(project => ({
    project, expanded: expansion.expanded(project.id),
    note: status.waiting.some(item => item.id === project.id) ? "Loading tasks…"
      : status.missing.some(item => item.id === project.id) ? "Tracks unavailable" : undefined,
  })) : [], (a, b) => a.project.id === b.project.id && a.project.label === b.project.label
    && a.expanded === b.expanded && a.note === b.note);
  const layout = useMemo(() => layoutGantt(snapshots, grouped, filter, grouped ? projectRows : undefined), [snapshots, grouped, filter, projectRows]);
=======
  const snapshots = useSameSnapshots(status.available);
  const held = useMemo(() => focusRunning
    ? snapshots.reduce((n, s) => n + s.tasks.filter(task => task.status !== "running").length, 0) : 0, [snapshots, focusRunning]);
  const layout = useMemo(() => layoutGantt(runningFocus ? runningOnly(snapshots) : snapshots, grouped, filter,
    runningFocus ? "running" : focusRunning ? "overview" : "work"), [snapshots, grouped, filter, focusRunning, runningFocus]);
>>>>>>> refs/remotes/central/main
  const keepAllProjects = grouped && !compact;
  const linkTo = useCallback((task: PositionedTask) => ganttTaskTarget(task.project, task.id, search, keepAllProjects), [search, keepAllProjects]);
  const direct = layout.tasks.filter(task => task.searchMatch).length;
  const related = layout.tasks.filter(task => task.searchMatch === false).length;
  // Projects without unfinished tasks keep a labelled row, but alone they do not replace the empty message.
  const showCanvas = layout.groups.length > 0 || layout.tasks.length > 0 || layout.more.length > 0 || Boolean(footer);
  return <>
    <TrackNotices status={status} grouped={grouped} showOffline={showOffline} />
    {focusRunning && (held > 0 || showHeld) && <div className={styles.heldToggle}>
      <ActionButton aria-pressed={showHeld} onClick={() => setShowHeld(shown => !shown)} data-gantt-show-held>
        {showHeld ? "Hide held work" : `Show held work (${held})`}
      </ActionButton>
      <span className={styles.message}>{showHeld ? "Running tasks first, then held, waiting and queued tasks." : "Showing running tasks only."}</span>
    </div>}
    <TrackMessage show={related > 0}>{direct} {direct === 1 ? "match" : "matches"} highlighted · {related} related {related === 1 ? "task" : "tasks"}</TrackMessage>
    {layout.unresolved && <p className={styles.message}>Some tasks form or depend on a dependency loop.</p>}
    {showCanvas ? <GanttCanvas layout={layout} compact={compact} fullView={fullView} selected={focused ? undefined : selectedKey}
<<<<<<< HEAD
      linkTo={linkTo} toggleProject={grouped ? expansion.toggle : undefined} moreTasks={moreTasks} footer={footer} />
      : <>{!pending && <p className={styles.message}>{emptyTracks(status, filter)}</p>}{footer}</>}
=======
      linkTo={linkTo} moreTasks={moreTasks} footer={footer} />
      : <>{!pending && <p className={styles.message}>{emptyTracks(status, filter, runningFocus)}</p>}{footer}</>}
>>>>>>> refs/remotes/central/main
    {!showCanvas && fullView}
  </>;
}

function projectGanttSearch(project?: string) {
  const params = new URLSearchParams({ view: "gantt" });
  if (project) params.set("scope", `project:${project}`);
  return `?${params}`;
}
