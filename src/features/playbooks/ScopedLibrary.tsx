import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { ApiError } from "../../api/client";
import { useScope } from "../../app/scope";
import { useProjects } from "../../app/useProjects";
import { ScopedStartRun } from "./StartRun";
import { Panel, Toolbar } from "../../components/layout/Workspace";
import { nextTab } from "../../components/nextTab";
import type { PlaybookNode, ScopedPlaybook, ScopedGraph, ScopedStep, ScopedCompileRecord } from "./scopedContracts";
import { ScopedReadState, useScopedCompileAction, useScopedRead } from "./scopedData";
import { ScopedCompile } from "./ScopedCompile";
import { ScopedTree } from "./ScopedTree";
import { ScopedVersions } from "./ScopedVersions";
import { ScopedWorkflow } from "./ScopedWorkflow";
import { ScopedDescription } from "./ScopedDescription";
import { AddPlaybook, DeletePlaybook } from "./ScopedActions";
import { withShape } from "./shapeWords";
import { CallTrail, readCallTrail, withCallTrail } from "./scopedCallTrail";
import styles from "./ScopedLibrary.module.css";

function FactList({ title, items }: { title: string; items: ReactNode[] }) {
  return <div><dt>{title}</dt><dd>{items.length ? <ul>{items.map((item, i) => <li key={i}>{item}</li>)}</ul> : "None"}</dd></div>;
}
const tabs = ["Workflow", "Description", "Compile", "Versions"] as const;
type Tab = typeof tabs[number];

function playbookSelection(search: URLSearchParams, id?: string, step?: string) {
  const next = new URLSearchParams(search);
  next.delete("playbookTab");
  next.delete("callTrail");
  if (id) next.set("playbook", id);
  else next.delete("playbook");
  if (step) next.set("step", step);
  else next.delete("step");
  return next;
}

function PlaybookDetail({ id, nodes }: { id: string; nodes: PlaybookNode[] }) {
  const [search, setSearch] = useSearchParams();
  const tab = tabs.find(name => search.get("playbookTab") === name.toLowerCase()) ?? "Workflow";
  const step = search.get("step") ?? undefined;
  const trail = readCallTrail(search);
  const path = `/${encodeURIComponent(id)}`;
  const playbook = useScopedRead<ScopedPlaybook>(path);
  const data = playbook.data;
  const needsGraph = tab === "Workflow" || (tab === "Description" && !!step);
  const graph = useScopedRead<ScopedGraph>(`${path}/graph`, needsGraph && !!data?.active_artifact);
  const compiles = useScopedRead<{ items: ScopedCompileRecord[] }>(`${path}/compiles`,
    data?.parent_id === null && (tab === "Compile" || tab === "Versions"));
  const action = useScopedCompileAction(path);
  function callSelection(target: string, step?: string) {
    const next = playbookSelection(search, target, step);
    // Calls may cross project scopes; show the destination in the authorized tree.
    if (!nodes.some(node => node.id === target)) next.delete("scope");
    return next;
  }
  function link(id: string, step?: string) { return `?${callSelection(id, step)}`; }
  function followCall(call: Extract<ScopedStep, { kind: "call" }>) {
    if (!data) return;
    const caller = withCallTrail(playbookSelection(search, id, call.id), trail);
    const destination = withCallTrail(callSelection(call.detail.playbook_id), [...trail, { playbook: id, name: data.name, step: call.id, title: call.title }]);
    setSearch(caller, { replace: true });
    setSearch(destination);
  }
  function sourceLink(step: string) {
    const next = new URLSearchParams(search);
    next.set("playbook", id);
    next.set("playbookTab", "description");
    next.set("step", step);
    return `?${next}`;
  }
  function setTab(next: Tab) {
    if (next === tab) return;
    setSearch(previous => {
      const query = new URLSearchParams(previous);
      if (next === "Workflow") query.delete("playbookTab");
      else query.set("playbookTab", next.toLowerCase());
      return query;
    });
  }
  if (!data || playbook.isError) return <ScopedReadState query={playbook} label="playbook" />;

  function content(data: ScopedPlaybook) {
    if (tab === "Workflow") {
      if (!data.active_artifact) return <p>No compiled workflow yet. Open Compile to see the latest attempt.</p>;
      if (!graph.data || graph.isError) return <ScopedReadState query={graph} label="compiled workflow" />;
      return <>
        <CallTrail trail={trail} name={data.name} link={(hop, index, step) => `?${withCallTrail(callSelection(hop.playbook, step), trail.slice(0, index))}`} />
        <ScopedWorkflow key={`${step}:${search.get("callTrail")}`} graph={graph.data} initialStep={step} onFollowCall={followCall} sourceLink={sourceLink} />
      </>;
    }
    if (tab === "Description") {
      const parent = data.parent_id ? playbookSelection(search, data.parent_id) : null;
      parent?.set("playbookTab", "description");
      return <ScopedDescription playbook={data} source={graph.data?.steps.find(s => s.id === step)?.source ?? null} parentLink={parent ? `?${parent}` : undefined} />;
    }
    if (data.parent_id) return <p>This child uses the compiles of <Link to={link(data.parent_id)}>{nodes.find(node => node.id === data.parent_id)?.name ?? "its parent"}</Link>.</p>;
    if (!compiles.data || compiles.isError) return <ScopedReadState query={compiles} label="compile history" />;
    return <>
      {action.isError && <p role="alert">{action.error instanceof ApiError && action.error.serverMessage || "Could not confirm the compile action. Check the current status before trying again."}</p>}
      {tab === "Compile" ? <ScopedCompile compile={compiles.data.items[0]} pending={action.isPending} refreshing={compiles.isFetching}
        onCompile={() => action.mutate({ kind: "compile", revision: data.revision })}
        onRefresh={() => void compiles.refetch()}
        onAnswer={(compileId, answer) => action.mutate({ kind: "answer", compileId, answer })}
        stepLink={link} playbookName={id => nodes.find(node => node.id === id)?.name ?? id} />
        : <ScopedVersions compiles={compiles.data.items} playbookPath={path} pending={action.isPending}
          onRestore={compileId => action.mutate({ kind: "restore", compileId })} />}
    </>;
  }
  return <Panel title={data.name} actions={<Toolbar><ScopedStartRun playbook={data} reload={() => playbook.refetch()} /><DeletePlaybook playbook={data} /></Toolbar>}>
    <header className={styles.header}>
      <p>{data.scope.kind === "server" ? "Server" : `Project: ${data.scope.project_id}`}</p>
      <p>{data.purpose}</p>
      <dl className={styles.facts}>
        <FactList title="Calls" items={data.calls.map(command => <a href={`#command-${encodeURIComponent(command)}`}>{command}</a>)} />
        <FactList title="Reacts to" items={data.reacts_to.map(event => <a href={`#event-${encodeURIComponent(event)}`}>{event}</a>)} />
        <FactList title="Takes" items={Object.entries(data.entries).map(([name, entry]) => <a href={`#entry-${encodeURIComponent(name)}`}>{withShape(name, entry.takes)}</a>)} />
        <FactList title="Ends with" items={Object.entries(data.entries).flatMap(([name, entry]) => Object.entries(entry.ends_with).map(([outcome, shape]) => <a href={`#outcome-${encodeURIComponent(name)}-${encodeURIComponent(outcome)}`}>{withShape(`${name} → ${outcome}`, shape)}</a>))} />
        <FactList title="Called by" items={data.called_by.map(caller => <Link to={link(caller.playbook_id, caller.step_id)}>{caller.playbook_name} · {caller.step_id}</Link>)} />
      </dl>
    </header>
    <div role="tablist" aria-label="Selected playbook" className={styles.tabs} onKeyDown={event => {
      const next = nextTab([...tabs], tab, event.key);
      if (next) { event.preventDefault(); setTab(next); document.getElementById(`scoped-tab-${next}`)?.focus(); }
    }}>
      {tabs.map(name => <button key={name} role="tab" id={`scoped-tab-${name}`} aria-controls={tab === name ? `scoped-panel-${name}` : undefined} aria-selected={tab === name} tabIndex={tab === name ? 0 : -1} onClick={() => setTab(name)}>{name}</button>)}
    </div>
    <div role="tabpanel" id={`scoped-panel-${tab}`} aria-labelledby={`scoped-tab-${tab}`} className={styles.tabPanel}>
      {content(data)}
    </div>
    <details><summary>Commands, events and entry points</summary>
      {data.calls.map(command => <p key={command} id={`command-${encodeURIComponent(command)}`}>Command: {command}</p>)}
      {data.reacts_to.map(event => <p key={event} id={`event-${encodeURIComponent(event)}`}>Event: {event}</p>)}
      {Object.entries(data.entries).map(([name, entry]) => <section key={name} id={`entry-${encodeURIComponent(name)}`}><h3>{name}</h3><pre>{JSON.stringify(entry.takes, null, 2)}</pre>
        {Object.entries(entry.ends_with).map(([outcome, shape]) => <p key={outcome} id={`outcome-${encodeURIComponent(name)}-${encodeURIComponent(outcome)}`}>{withShape(outcome, shape)}</p>)}
      </section>)}
    </details>
  </Panel>;
}
export function ScopedLibrary() {
  const [scope] = useScope();
  const [search, setSearch] = useSearchParams();
  const project = scope.kind === "project" ? scope.project_id : null;
  const projects = useProjects();
  const list = useScopedRead<{ items: PlaybookNode[] }>(project ? `/?${new URLSearchParams({ project_id: project })}` : "/");
  const selected = search.get("playbook") ?? undefined;
  const nodes = list.data?.items.filter(n => !project || n.scope.kind === "server" || n.scope.project_id === project);
  const first = nodes?.find(n => !n.parent_id && (!project || (n.scope.kind === "project" && n.scope.project_id === project))) ?? nodes?.find(n => !n.parent_id);
  const id = selected ?? first?.id;
  const back = playbookSelection(search);
  return <div className={styles.workspace} data-focused={Boolean(selected)}>
    <div className={styles.roster}><Panel title="Playbook library" description="Browse project and server playbooks.">
      <AddPlaybook />
      {!nodes || list.isError ? <ScopedReadState query={list} label="playbook library" /> : nodes.length ? <ScopedTree nodes={nodes} project={project} projects={projects.data?.view ?? []} selected={id} onSelect={id => setSearch(previous => playbookSelection(previous, id))} /> : <p>No playbooks in this scope.</p>}
    </Panel></div>
    <div className={styles.detail} data-preview={!selected}>
      {selected && <Link className={styles.back} to={`?${back}`}>All playbooks</Link>}
      {id && nodes?.some(n => n.id === id) ? <PlaybookDetail key={id} id={id} nodes={nodes} /> : selected && nodes ? <p>This playbook is unavailable in this scope.</p> : null}
    </div>
  </div>;
}
