import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ArrowDownLeft, ArrowUpRight, Plus } from "lucide-react";
import { canonicalUuid } from "../../../api/adapters/contract";
import { nodeLabel } from "../../../api/adapters/humanGraph";
import { type Dependency, type OtherTask } from "../../../api/crossProjectDependencies";
import { useGraphList } from "../../../api/humanGraphReads";
import { useProjects } from "../../../app/useProjects";
import { useSession } from "../../../app/session";
import { ActionButton } from "../../../components/layout/Workspace";
import { QueryStatus } from "../../../components/QueryStatus/QueryStatus";
import { useDependencies, useDependencyChange } from "./dependencyQueries";
import styles from "./CrossProjectDependencies.module.css";
import parts from "./Inspector.module.css";

function OtherEndpoint({ other, search }: { other: OtherTask | null; search: string }) {
  if (!other) return <span>Task unavailable</span>;
  const label = `${other.project_name} · ${other.title}`;
  if (!other.enabled) return <span>{label} (project stopped)</span>;
  const params = new URLSearchParams(search);
  params.set("scope", `project:${other.project_id}`);
  for (const key of ["taskProject", "root", "revision"]) params.delete(key);
  return <Link to={{ pathname: `/work/${other.task_id}`, search: `?${params}` }}>{label}</Link>;
}

function Edge({ edge, search, disabled, remove }: {
  edge: Dependency; search: string; disabled: boolean; remove(): void;
}) {
  const incoming = edge.direction === "incoming";
  const Arrow = incoming ? ArrowDownLeft : ArrowUpRight;
  const [confirm, setConfirm] = useState(false);
  const other = edge.other;
  return <li>
    <div className={styles.edge}>
      <div className={parts.meta}><Arrow aria-hidden size={14} /> {incoming ? "Blocks this task" : "This task blocks"}
        {" · "}{edge.satisfied ? "Satisfied" : "Not satisfied"}</div>
      <OtherEndpoint other={other} search={search} />
      {other && <span className={parts.meta}>{nodeLabel(other.task_state)}</span>}
    </div>
    {incoming && (confirm ? <div className={styles.actions}>
      <span>Remove this blocker?</span>
      <ActionButton disabled={disabled} onClick={() => { setConfirm(false); remove(); }}>Remove blocker</ActionButton>
      <ActionButton disabled={disabled} onClick={() => setConfirm(false)}>Cancel</ActionButton>
    </div> : <ActionButton disabled={disabled} onClick={() => setConfirm(true)}
      aria-label={`Remove blocker ${other?.title ?? "unavailable task"}`}>Remove</ActionButton>)}
  </li>;
}

function BlockerPicker({ project, edges, disabled, add }: {
  project: string; edges: Dependency[]; disabled: boolean; add(id: string): void;
}) {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input.trim()), 250);
    return () => clearTimeout(timer);
  }, [input]);
  const query = useGraphList(project, "task", search);
  const existing = new Set(edges.filter(e => e.direction === "incoming" && e.other?.project_id === project).map(e => e.other!.task_id));
  const tasks = query.data?.pages.flatMap(page => page.data.items)
    .filter(t => !t.deleted && !t.retired && t.task_state !== "canceled" && !existing.has(t.id)) ?? [];
  const titles = new Set<string>();
  const duplicates = new Set<string>();
  for (const task of tasks) {
    if (titles.has(task.title)) duplicates.add(task.title);
    titles.add(task.title);
  }
  const busy = query.isFetching || search !== input.trim();
  const chosen = tasks.find(t => t.id === selected);
  const selectable = !disabled && !busy && !query.isError;
  return <form className={styles.picker} onSubmit={event => {
    event.preventDefault();
    if (chosen && selectable) add(chosen.id);
  }}>
    <label>Find a prerequisite
      <input type="search" placeholder="Search tasks" maxLength={256} value={input} disabled={disabled}
        onChange={event => { setInput(event.target.value); setSelected(""); }} />
    </label>
    {query.isError ? <QueryStatus status="error" label="tasks in this project" error={query.error} onRetry={() => void query.refetch()} /> : <>
      <label>Prerequisite
        <select value={chosen?.id ?? ""} disabled={!selectable || !tasks.length} required onChange={event => setSelected(event.target.value)}>
          <option value="">{busy ? "Loading tasks…" : tasks.length ? "Choose a task" : "No matching tasks"}</option>
          {tasks.map(t => <option value={t.id} key={t.id}>{t.title}{duplicates.has(t.title) && ` · ${t.id}`}</option>)}
        </select>
      </label>
      {chosen && <p className={parts.meta}>{chosen.title} · {nodeLabel(chosen.task_state)}{duplicates.has(chosen.title) && ` · ${chosen.id}`}</p>}
      {query.hasNextPage && <ActionButton disabled={!selectable} onClick={() => void query.fetchNextPage()}>Load more tasks</ActionButton>}
      {!query.hasNextPage && query.data?.pages.at(-1)?.data.next_cursor && <p className={parts.meta}>More tasks exist. Refine your search.</p>}
      <ActionButton type="submit" disabled={!selectable || !chosen}>Add dependency</ActionButton>
    </>}
  </form>;
}

function ChooseBlocker({ project, edges, disabled, add }: {
  project: string; edges: Dependency[]; disabled: boolean; add(source: string, id: string): void;
}) {
  const [source, setSource] = useState("");
  const query = useProjects();
  if (query.isError || !query.data) return <QueryStatus status={query.isError ? "error" : "pending"} error={query.error}
    label="projects" onRetry={() => void query.refetch()} />;
  const projects = query.data.view.filter(p => p.id !== project && canonicalUuid(p.id));
  if (!projects.length) return <p className={parts.meta}>No other projects available.</p>;
  const selected = projects.find(p => p.id === source);
  return <div className={styles.picker}>
    <label>Prerequisite project
      <select value={selected?.id ?? ""} disabled={disabled} onChange={event => setSource(event.target.value)}>
        <option value="">Choose a project</option>
        {projects.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
      </select>
    </label>
    {selected && <BlockerPicker key={source} project={source} edges={edges} disabled={disabled} add={id => add(source, id)} />}
  </div>;
}

export function CrossProjectDependencies({ project, task, search }: { project: string; task: string; search: string }) {
  const { bootstrap, connection } = useSession();
  const [adding, setAdding] = useState(false);
  const query = useDependencies(project, task);
  const { change, retry, reset, pending, problem, confirmed } = useDependencyChange(project, task);
  useEffect(() => { if (confirmed === "add") setAdding(false); }, [confirmed]);
  const pages = query.data?.pages ?? [];
  const current = pages[0];
  const edges = pages.flatMap(p => p.items);
  const changed = pages.some(p => p.version !== current?.version) || edges.length !== new Set(edges.map(e => e.edge_id)).size;
  const disabled = connection !== "connected" || pending || !!retry || query.isFetching;
  const canAdd = current?.can_add && bootstrap.capability("projects.read").enabled;
  return <div className={styles.panel}>
    <div className={styles.actions}>
      <h4 tabIndex={-1} data-cross-dependencies>Cross-project dependencies</h4>
      {canAdd && !query.isError && !changed && <ActionButton disabled={disabled} aria-expanded={adding} onClick={() => { reset(); setAdding(!adding); }}>
        {adding ? "Cancel" : <><Plus size={14} aria-hidden />Add blocker</>}
      </ActionButton>}
    </div>
    {query.isError || !current ? <QueryStatus status={query.isError ? "error" : "pending"} label="cross-project dependencies"
      onRetry={() => void query.refetch()} error={query.error} /> : changed ? <p role="status">Dependencies changed. <ActionButton onClick={() => void query.refetch()}>Refresh dependencies</ActionButton></p> : <>
      {canAdd && adding && <ChooseBlocker project={project} edges={edges} disabled={disabled}
        add={(blocker_project_id, blocker_id) => change({ action: "add", blocker_project_id, blocker_id }, current.version)} />}
      {!!edges.length && <ul className={styles.edges} aria-label="Cross-project dependencies">
        {edges.map(edge => <Edge key={edge.edge_id} edge={edge} search={search} disabled={disabled}
          remove={() => change({ action: "remove", edge_id: edge.edge_id }, current.version)} />)}
      </ul>}
      {!edges.length && !adding && <p className={parts.meta}>No cross-project dependencies.</p>}
      {query.hasNextPage && <ActionButton disabled={disabled} onClick={() => void query.fetchNextPage()}>Load more dependencies</ActionButton>}
    </>}
    {problem && <div className={styles.actions} role="alert">{problem}{retry && <ActionButton disabled={connection !== "connected"} onClick={retry}>Retry request</ActionButton>}</div>}
    {pending && <p role="status">Updating dependencies…</p>}
    {confirmed && <p role="status">Dependency {confirmed === "add" ? "added" : "removed"}.</p>}
  </div>;
}
