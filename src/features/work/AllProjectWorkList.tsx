import { TaskStatusLegend } from "./TaskStatusLegend";
import { useLatestSearchParams } from "../../app/useLatestSearchParams";
import type { ReactNode } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { PANEL_READ, useSession } from "../../app/session";
import { adaptWorkTaskList, WORK_PAGE_SIZE, type WorkProject, type WorkTask } from "../../api/adapters/workTaskList";
import { apiGet } from "../../api/client";
import { queryKey } from "../../api/queryKeys";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { ActionButton, Panel, Toolbar } from "../../components/layout/Workspace";
import { listStatus, rowStatus, workStateFilter, type WorkStateFilter } from "./labels";
import { queueDeadline, queueStatus, useQueueClock } from "./mergeQueue";
import { StatusIcon } from "./StatusIcon";
import { WorkFilters } from "./WorkFilters";
import { LabelGate, LabelSummary } from "./LabelProgress";
import { taskSearch, updateWorkFilter } from "./taskSearch";
import { LABEL_PARAM } from "../../api/adapters/labelProgress";
import styles from "./WorkWorkspace.module.css";

type Stream = { state?: string; cursor?: string; sort?: string };

type StreamPage = ReturnType<typeof adaptWorkTaskList> & { state?: string; sort?: string };
type TaskRow = { task: WorkTask; projects: WorkProject[] };

function initialStreams(state: WorkStateFilter): Stream[] {
  return [{ state: state === "all" || state === "open" ? undefined : state }];
}

async function readStream(stream: Stream, q: string, label: string | null, signal: AbortSignal): Promise<StreamPage> {
  const search = new URLSearchParams({ limit: String(WORK_PAGE_SIZE) });
  if (q) search.set("q", q);
  // The server applies the exact label; rows are never filtered here.
  if (label) search.set(LABEL_PARAM, label);
  if (stream.state) search.set("state", stream.state);
  if (stream.sort) search.set("sort", stream.sort);
  if (stream.cursor) search.set("cursor", stream.cursor);
  const page = adaptWorkTaskList(await apiGet<unknown>(`/api/human/work/tasks?${search}`, signal), stream.state);
  return { ...page, state: stream.state, sort: stream.sort };
}

function nextStreams(pages: StreamPage[], previous: Stream[][]) {
  const next: Stream[] = [];
  const seen = previous.flat();
  for (const { state, sort, next_cursor } of pages) {
    if (!next_cursor) continue;
    if (seen.some(stream => stream.state === state && stream.cursor === next_cursor)) continue;
    next.push({ state, sort, cursor: next_cursor });
  }
  return next.length ? next : undefined;
}

function useProjectList(q: string, state: WorkStateFilter, label: string | null, enabled: boolean) {
  const { queryContext } = useSession();
  const client = useQueryClient();
  const key = queryKey(queryContext, "all-project-work", { q, state, label });
  const query = useInfiniteQuery({
    queryKey: key,
    initialPageParam: initialStreams(state).map((stream): Stream => ({ ...stream, sort: !["all", "completed", "canceled"].includes(state) ? "readiness" : undefined })),
    queryFn: ({ pageParam, signal }) => Promise.all(pageParam.map(stream => readStream(stream, q, label, signal))),
    getNextPageParam: (last, _pages, _param, previous) => nextStreams(last, previous),
    meta: PANEL_READ,
    refetchOnWindowFocus: false,
    refetchOnMount: query => query.state.isInvalidated,
    enabled,
    refetchInterval: 20_000,
  });

  const refresh = () => void client.resetQueries({ queryKey: key, exact: true });
  return { query, refresh };
}

function workspaceProjects(projects: WorkProject[]) {
  const groups = new Map<string, WorkProject[]>();
  for (const project of projects) {
    const group = groups.get(project.workspace_id) ?? [];
    group.push(project);
    groups.set(project.workspace_id, group);
  }
  return groups;
}

function visibleTasks(pages: StreamPage[][]) {
  const rows = new Map<string, TaskRow>();
  for (const page of pages.flat()) {
    const projects = workspaceProjects(page.projects);
    for (const task of page.items) {
      const group = projects.get(task.workspace_id);
      if (group && !rows.has(task.id)) rows.set(task.id, { task, projects: group });
    }
  }
  const visible = [...rows.values()];
  return visible;
}

/** The row's selection: the task opens in the detail pane; the list's scope, search, state and label stay as they are. */
export type AllProjectSelection = { id: string; project: string };

export function allProjectTaskLink(params: URLSearchParams, id: string, project: string) {
  const next = new URLSearchParams(params);
  for (const name of ["root", "focus", "revision"]) next.delete(name);
  next.set("taskProject", project);
  next.set("view", "list");
  return { pathname: `/work/${encodeURIComponent(id)}`, search: `?${next}` };
}

function isSelected(selected: AllProjectSelection | undefined, id: string, project: string) {
  return selected?.id === id && selected.project === project;
}

function TaskRows({ visible, params, selected }: { visible: TaskRow[]; params: URLSearchParams; selected?: AllProjectSelection }) {
  const now = useQueueClock(visible.map(({ task }) => queueDeadline(task.reason)));
  return (
    <><TaskStatusLegend /><ul className={styles.rows} aria-label="Tasks">
      {visible.flatMap(({ task, projects }) => {
        const status = queueStatus(listStatus(task), task.reason, now);
        const description = rowStatus(status, task.reason);
        return projects.map(project => <li key={`${task.id}:${project.id}`} data-selected={isSelected(selected, task.id, project.id)}>
          <Link className={styles.row} aria-label={`${task.title}, ${project.name}, ${description}`}
            aria-current={isSelected(selected, task.id, project.id) ? "page" : undefined}
            to={allProjectTaskLink(params, task.id, project.id)}>
            <StatusIcon status={status}/>
            <span className={styles.rowTitle} title={task.title}>{task.title}</span>
            <span className={styles.rowStatus} data-queued={status === "merge_queued" || undefined} data-awaiting-checks={status === "awaiting_checks" || undefined}>{description}</span>
            <span className={styles.rowProject} title={project.name}>{project.name}</span>
          </Link>
        </li>);
      })}
    </ul></>
  );
}

function ListContents({ visible, unavailable, params, selected }: { visible: TaskRow[]; unavailable: number; params: URLSearchParams; selected?: AllProjectSelection }) {
  return <>
    {unavailable > 0 && <p role="status" className={styles.meta}>
      Task records are unavailable for {unavailable} {unavailable === 1 ? "project" : "projects"}.
    </p>}
    {visible.length === 0 ? <p>{unavailable ? "No matching tasks in available projects." : "No matching tasks across projects."}</p> :
      <TaskRows visible={visible} params={params} selected={selected} />}
  </>;
}

function listTitle(count: number) {
  return `${count} ${count === 1 ? "task" : "tasks"} loaded`;
}

/** With a selection, `inspector` shows the task beside the list; selecting never rewrites the list's filters. */
export function AllProjectWorkList({ views, selected, inspector }: { views?: ReactNode; selected?: AllProjectSelection; inspector?: ReactNode }) {
  const [params, setParams] = useLatestSearchParams();
  const { q, label } = taskSearch(params);
  const state = workStateFilter(params.get("state"));
  const { query, refresh } = useProjectList(q, state, label, true);
  const update = (key: "q" | "state" | "label", value: string) => setParams(old => updateWorkFilter(old, key, value));
  const pages = query.data?.pages ?? [];
  const visible = visibleTasks(pages);
  const unavailable = Math.max(0, ...(pages[0] ?? []).map(p => p.unavailable_projects));
  const ready = !!query.data && !query.isError;
  const title = ready ? listTitle(visible.length) : "Tasks";
  const projectFor = (workspace: string) => pages.flat().flatMap(page => page.projects).find(project => project.workspace_id === workspace)?.id;

  const list = <div className={styles.mainPane}>
      <LabelSummary label={label} q={q} projectFor={projectFor}/>
      <Panel title={title} actions={<ActionButton disabled={query.isFetching} onClick={refresh}>Refresh list</ActionButton>}>
        {!ready ? <QueryStatus status={query.isError ? "error" : "pending"}
          error={query.error} label="tasks" onRetry={refresh}/> : <LabelGate label={label}>
          <ListContents visible={visible} unavailable={unavailable} params={params} selected={selected} />
          {query.hasNextPage && <ActionButton className={styles.moreTasks} disabled={query.isFetching}
            onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "Loading tasks…" : "Load more tasks"}</ActionButton>}
        </LabelGate>}
      </Panel>
    </div>;

  return <>
    <Toolbar className={styles.toolbar}>
      {views}
      <WorkFilters q={q} state={state} label={label} onChange={update} allProjects/>
    </Toolbar>
    {/* One stable wrapper, so selecting a task never remounts the list (scroll and loaded pages stay). */}
    <div className={inspector ? styles.panes : `${styles.panes} ${styles.singlePane}`}>
      {list}
      {inspector && <div className={styles.inspector} data-work-inspector>{inspector}</div>}
    </div>
  </>;
}
