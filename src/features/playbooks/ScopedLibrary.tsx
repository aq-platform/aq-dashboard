import { type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { useScope } from "../../app/scope";
import { useProjects } from "../../app/useProjects";
import { Panel } from "../../components/layout/Workspace";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { nextTab } from "../../components/nextTab";
import { type PlaybookNode, type ScopedPlaybook, type ScopedGraph } from "./scopedContracts";
import { ScopedTree } from "./ScopedTree";
import { ScopedWorkflow } from "./ScopedWorkflow";
import { useScopedRead } from "./scopedReads";
import { ScopedDescription } from "./ScopedDescription";
import { AddPlaybook, DeletePlaybook } from "./ScopedActions";
import styles from "./ScopedLibrary.module.css";

function ReadState({ query, label }: { query: { isError: boolean; error: Error | null; refetch(): Promise<unknown> }; label: string }) {
  return <QueryStatus status={query.isError ? "error" : "pending"} error={query.error} label={label} onRetry={() => void query.refetch()} />;
}
function FactList({ title, items }: { title: string; items: ReactNode[] }) {
  return <div><dt>{title}</dt><dd>{items.length ? <ul>{items.map((item, i) => <li key={i}>{item}</li>)}</ul> : "None"}</dd></div>;
}
const tabs = ["Workflow", "Description", "Compile", "Versions"] as const;
type Tab = typeof tabs[number];
function PlaybookDetail({ id, search }: { id: string; search: URLSearchParams }) {
  const [, setSearch] = useSearchParams();
  const tab: Tab = tabs.find(name => name.toLowerCase() === search.get("tab")) ?? "Workflow";
  function setTab(name: Tab) { setSearch(previous => { const next = new URLSearchParams(previous); next.set("tab", name.toLowerCase()); return next; }); }
  const playbook = useScopedRead<ScopedPlaybook>("scoped-playbook", `/${encodeURIComponent(id)}`, id);
  const graph = useScopedRead<ScopedGraph>("scoped-playbook-graph", `/${encodeURIComponent(id)}/graph`, id);
  const data = playbook.data;
  function link(id: string, tab?: string) { const query = new URLSearchParams(search); query.set("playbook", id); if (tab) query.set("tab", tab); return `?${query}`; }
  if (!data || playbook.isError) return <ReadState query={playbook} label="playbook" />;
  return <Panel title={data.name} actions={<DeletePlaybook playbook={data} />}>
    <header className={styles.header}>
      <p>{data.scope.kind === "server" ? "Server" : `Project: ${data.scope.project_id}`}</p>
      <p>{data.purpose}</p>
      <dl className={styles.facts}>
        <FactList title="Calls" items={data.calls.map(command => <a href={`#command-${encodeURIComponent(command)}`}>{command}</a>)} />
        <FactList title="Reacts to" items={data.reacts_to.map(event => <a href={`#event-${encodeURIComponent(event)}`}>{event}</a>)} />
        <FactList title="Takes" items={Object.entries(data.entries).map(([name, entry]) => <a href={`#entry-${encodeURIComponent(name)}`}>{name}: {JSON.stringify(entry.takes)}</a>)} />
        <FactList title="Ends with" items={Object.entries(data.entries).flatMap(([name, entry]) => Object.entries(entry.ends_with).map(([outcome, shape]) => <a href={`#outcome-${encodeURIComponent(name)}-${encodeURIComponent(outcome)}`}>{name} → {outcome}: {JSON.stringify(shape)}</a>))} />
        <FactList title="Called by" items={data.called_by.map(caller => <Link to={link(caller.playbook_id)}>{caller.playbook_name} · {caller.step_id}</Link>)} />
      </dl>
    </header>
    <div role="tablist" aria-label="Selected playbook" className={styles.tabs} onKeyDown={event => {
      const next = nextTab([...tabs], tab, event.key);
      if (next) { event.preventDefault(); setTab(next); document.getElementById(`scoped-tab-${next}`)?.focus(); }
    }}>
      {tabs.map(name => <button key={name} role="tab" id={`scoped-tab-${name}`} aria-controls={tab === name ? `scoped-panel-${name}` : undefined} aria-selected={tab === name} tabIndex={tab === name ? 0 : -1} onClick={() => setTab(name)}>{name}</button>)}
    </div>
    <div role="tabpanel" id={`scoped-panel-${tab}`} aria-labelledby={`scoped-tab-${tab}`} className={styles.tabPanel}>
      {tab === "Workflow" ? graph.data && !graph.isError ? <ScopedWorkflow key={id} graph={graph.data} /> : <ReadState query={graph} label="compiled workflow" /> : tab === "Description" ? <ScopedDescription playbook={data} parentLink={data.parent_id ? link(data.parent_id, "description") : undefined} /> : <p>{tab} view is not available yet.{data.parent_id && " This child uses its parent’s description and compiles."}</p>}
    </div>
    <details><summary>Commands, events and entry points</summary>
      {data.calls.map(command => <p key={command} id={`command-${encodeURIComponent(command)}`}>Command: {command}</p>)}
      {data.reacts_to.map(event => <p key={event} id={`event-${encodeURIComponent(event)}`}>Event: {event}</p>)}
      {Object.entries(data.entries).map(([name, entry]) => <section key={name} id={`entry-${encodeURIComponent(name)}`}><h3>{name}</h3><pre>{JSON.stringify(entry.takes, null, 2)}</pre>
        {Object.entries(entry.ends_with).map(([outcome, shape]) => <p key={outcome} id={`outcome-${encodeURIComponent(name)}-${encodeURIComponent(outcome)}`}>{outcome}: {JSON.stringify(shape)}</p>)}
      </section>)}
    </details>
  </Panel>;
}
export function ScopedLibrary() {
  const [scope] = useScope();
  const [search, setSearch] = useSearchParams();
  const project = scope.kind === "project" ? scope.project_id : null;
  const projects = useProjects();
  const list = useScopedRead<{ items: PlaybookNode[] }>("scoped-playbooks", project ? `/?${new URLSearchParams({ project_id: project })}` : "/");
  const selected = search.get("playbook") ?? undefined;
  const nodes = list.data?.items.filter(n => !project || n.scope.kind === "server" || n.scope.project_id === project);
  const first = nodes?.find(n => !n.parent_id && (!project || (n.scope.kind === "project" && n.scope.project_id === project))) ?? nodes?.find(n => !n.parent_id);
  const id = selected ?? first?.id;
  const back = new URLSearchParams(search); back.delete("playbook");
  return <div className={styles.workspace} data-focused={Boolean(selected)}>
    <div className={styles.roster}><Panel title="Playbook library" description="Browse project and server playbooks.">
      <AddPlaybook />
      {!nodes || list.isError ? <ReadState query={list} label="playbook library" /> : nodes.length ? <ScopedTree nodes={nodes} project={project} projects={projects.data?.view ?? []} selected={id} onSelect={id => setSearch(previous => { const next = new URLSearchParams(previous); next.set("playbook", id); return next; })} /> : <p>No playbooks in this scope.</p>}
    </Panel></div>
    <div className={styles.detail} data-preview={!selected}>
      {selected && <Link className={styles.back} to={`?${back}`}>All playbooks</Link>}
      {id && nodes?.some(n => n.id === id) ? <PlaybookDetail key={id} id={id} search={search} /> : selected && nodes ? <p>This playbook is unavailable in this scope.</p> : null}
    </div>
  </div>;
}
