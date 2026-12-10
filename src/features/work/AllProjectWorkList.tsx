import { useLatestSearchParams } from "../../app/useLatestSearchParams";
import type { ReactNode } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { PANEL_READ, useSession } from "../../app/session";
import { useRead } from "../../app/useRead";
import { adaptSwarm, SWARM_POLL_MS, type SwarmView } from "../../api/adapters/swarm";
import type { Swarm } from "../../api/wire/swarm";
import { adaptWorkTaskList, WORK_PAGE_SIZE, type WorkProject, type WorkTask } from "../../api/adapters/workTaskList";
import { apiGet } from "../../api/client";
import { validGraphId } from "../../api/adapters/humanGraph";
import { queryKey } from "../../api/queryKeys";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { ActionButton, Panel, Toolbar } from "../../components/layout/Workspace";
import { listStatus, TASK_STATUS_LABEL, workStateFilter, type WorkStateFilter } from "./labels";
import { StatusIcon } from "./StatusIcon";
import { WorkFilters } from "./WorkFilters";
import { LabelGate, LabelSummary } from "./LabelProgress";
import { LABEL_PARAM, labelParam } from "../../api/adapters/labelProgress";
import styles from "./WorkWorkspace.module.css";

type Stream = { state?: string; cursor?: string };

type StreamPage = ReturnType<typeof adaptWorkTaskList> & { state?: string };
type TaskRow = { task: WorkTask; projects: WorkProject[] };

function initialStreams(state: WorkStateFilter): Stream[] {
  if (state === "open") return [{ state: "active" }, { state: "draft" }];
  return [{ state: state === "all" ? undefined : state }];
}

async function readStream(stream: Stream, q: string, label: string | null, signal: AbortSignal): Promise<StreamPage> {
  const search = new URLSearchParams({ limit: String(WORK_PAGE_SIZE) });
  if (q) search.set("q", q);
  // The server applies the exact label; rows are never filtered here.
  if (label) search.set(LABEL_PARAM, label);
  if (stream.state) search.set("state", stream.state);
  if (stream.cursor) search.set("cursor", stream.cursor);
  const page = adaptWorkTaskList(await apiGet<unknown>(`/api/human/work/tasks?${search}`, signal), stream.state);
  return { ...page, state: stream.state };
}

function nextStreams(pages: StreamPage[], previous: Stream[][]) {
  const next: Stream[] = [];
  const seen = previous.flat();
  for (const { state, next_cursor } of pages) {
    if (!next_cursor) continue;
    if (seen.some(stream => stream.state === state && stream.cursor === next_cursor)) continue;
    next.push({ state, cursor: next_cursor });
  }
  return next.length ? next : undefined;
}

function useProjectList(q: string, state: WorkStateFilter, label: string | null, enabled: boolean) {
  const { queryContext } = useSession();
  const client = useQueryClient();
  const key = queryKey(queryContext, "all-project-work", { q, state, label });
  const query = useInfiniteQuery({
    queryKey: key,
    initialPageParam: initialStreams(state),
    queryFn: ({ pageParam, signal }) => Promise.all(pageParam.map(stream => readStream(stream, q, label, signal))),
    getNextPageParam: (last, _pages, _param, previous) => nextStreams(last, previous),
    meta: PANEL_READ,
    refetchOnWindowFocus: false,
    refetchOnMount: query => query.state.isInvalidated,
    enabled,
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

function visibleTasks(pages: StreamPage[][], state: WorkStateFilter) {
  const rows = new Map<string, TaskRow>();
  for (const page of pages.flat()) {
    const projects = workspaceProjects(page.projects);
    for (const task of page.items) {
      const group = projects.get(task.workspace_id);
      if (group && !rows.has(task.id)) rows.set(task.id, { task, projects: group });
    }
  }
  const visible = [...rows.values()];
  if (state === "open") visible.sort((a, b) =>
    Date.parse(b.task.updated_at) - Date.parse(a.task.updated_at) || b.task.id.localeCompare(a.task.id));
  return visible;
}

/** A task an attempt executes now, from the swarm read: the same agents the swarm view shows. */
export type RunningRow = { task: { id: string; title: string }; project: { id: string; label: string } };

/** The all-project task list carries no attempt facts, so Running lists the swarm's agents that work on a task. */
export function swarmRunningTasks(view: SwarmView | undefined): RunningRow[] {
  const rows = new Map<string, RunningRow>();
  for (const machine of view?.machines ?? []) for (const node of machine.nodes) for (const agent of node.agents) {
    if (agent.task && validGraphId(agent.task.id) && validGraphId(agent.project.id) && !rows.has(agent.task.id)) rows.set(agent.task.id, { task: agent.task, project: agent.project });
  }
  return [...rows.values()];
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

function RunningRows({ rows, params, selected }: { rows: RunningRow[]; params: URLSearchParams; selected?: AllProjectSelection }) {
  return (
    <ul className={styles.rows} aria-label="Tasks">
      {rows.map(({ task, project }) => <li key={task.id} data-selected={isSelected(selected, task.id, project.id)}>
        <Link className={styles.row} aria-label={`${task.title}, ${project.label}, ${TASK_STATUS_LABEL.running}`}
          aria-current={isSelected(selected, task.id, project.id) ? "page" : undefined}
          to={allProjectTaskLink(params, task.id, project.id)}>
          <StatusIcon status="running"/>
          <span className={styles.rowTitle} title={task.title}>{task.title}</span>
          <span className={styles.rowProject} title={project.label}>{project.label}</span>
        </Link>
      </li>)}
    </ul>
  );
}

function RunningList({ q, params, selected }: { q: string; params: URLSearchParams; selected?: AllProjectSelection }) {
  const { bootstrap } = useSession();
  const enabled = bootstrap.capability("swarm.read").enabled;
  // Shares the swarm view's query (same resource and path), so both count the same agents.
  const swarm = useRead<Swarm, SwarmView>({ resource: "swarm", path: "/api/v1/swarm", adapt: adaptSwarm, pollMs: SWARM_POLL_MS, enabled, meta: PANEL_READ });
  const needle = q.toLowerCase();
  const rows = swarmRunningTasks(swarm.data?.view).filter(row => !needle || row.task.title.toLowerCase().includes(needle));
  const refresh = () => void swarm.refetch();
  if (!enabled) return <Panel title="Running tasks"><p role="note">Running tasks come from the swarm read, which this server does not offer.</p></Panel>;
  return <Panel title={swarm.data ? `${rows.length} ${rows.length === 1 ? "task" : "tasks"} running` : "Running tasks"}
    actions={<ActionButton disabled={swarm.isFetching} onClick={refresh}>Refresh list</ActionButton>}>
    {!swarm.data ? <QueryStatus status={swarm.isError ? "error" : "pending"} error={swarm.error} label="running tasks" onRetry={refresh}/>
      : rows.length ? <RunningRows rows={rows} params={params} selected={selected}/> : <p>No tasks are running.</p>}
  </Panel>;
}

function TaskRows({ visible, params, selected }: { visible: TaskRow[]; params: URLSearchParams; selected?: AllProjectSelection }) {
  return (
    <ul className={styles.rows} aria-label="Tasks">
      {visible.flatMap(({ task, projects }) => {
        const status = listStatus(task, undefined);
        return projects.map(project => <li key={`${task.id}:${project.id}`} data-selected={isSelected(selected, task.id, project.id)}>
          <Link className={styles.row} aria-label={`${task.title}, ${project.name}, ${TASK_STATUS_LABEL[status]}`}
            aria-current={isSelected(selected, task.id, project.id) ? "page" : undefined}
            to={allProjectTaskLink(params, task.id, project.id)}>
            <StatusIcon status={status}/>
            <span className={styles.rowTitle} title={task.title}>{task.title}</span>
            <span className={styles.rowProject} title={project.name}>{project.name}</span>
          </Link>
        </li>);
      })}
    </ul>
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
  const q = (params.get("q") ?? "").slice(0, 256).trim();
  const state = workStateFilter(params.get("state"));
  const label = labelParam(params.get(LABEL_PARAM));
  const running = state === "running";
  const { query, refresh } = useProjectList(q, running ? "active" : state, label, !running);
  const update = (key: "q" | "state" | "label", value: string) => setParams(old => {
    const next = new URLSearchParams(old);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  });
  const pages = query.data?.pages ?? [];
  const visible = visibleTasks(pages, state);
  const unavailable = Math.max(0, ...(pages[0] ?? []).map(p => p.unavailable_projects));
  const ready = !!query.data && !query.isError;
  const title = ready ? listTitle(visible.length) : "Tasks";
  const projectFor = (workspace: string) => pages.flat().flatMap(page => page.projects).find(project => project.workspace_id === workspace)?.id;

  const list = <div className={styles.mainPane}>
      {label && <LabelSummary label={label} projectFor={projectFor}/>}
      {running ? <>
        {label && <p role="note" className={styles.meta}>Running tasks come from the swarm read; the label filter does not apply to them.</p>}
        <RunningList q={q} params={params} selected={selected}/>
      </> : <Panel title={title} actions={<ActionButton disabled={query.isFetching} onClick={refresh}>Refresh list</ActionButton>}>
        {!ready ? <QueryStatus status={query.isError ? "error" : "pending"}
          error={query.error} label="tasks" onRetry={refresh}/> : <LabelGate label={label}>
          <ListContents visible={visible} unavailable={unavailable} params={params} selected={selected} />
          {query.hasNextPage && <ActionButton className={styles.moreTasks} disabled={query.isFetching}
            onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "Loading tasks…" : "Load more tasks"}</ActionButton>}
        </LabelGate>}
      </Panel>}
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
