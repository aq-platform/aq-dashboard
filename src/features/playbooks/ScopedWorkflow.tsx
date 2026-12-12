import { useEffect, useMemo, useRef, useState } from "react";
import dagre from "@dagrejs/dagre";
import type { ScopedGraph } from "./scopedContracts";
import { ScopedStepInspector } from "./ScopedStepInspector";
import { RunValues, valueSteps } from "./RunValues";
import styles from "./ScopedLibrary.module.css";

<<<<<<< HEAD
export function ScopedWorkflow({ graph }: { graph: ScopedGraph }) {
  const [selected, setSelected] = useState<string>();
  const [valueName, setValueName] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const diagramRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (selected) heading.current?.focus(); }, [selected]);
  const related = valueSteps(graph.values.find(value => value.name === valueName));
  function navigate(id: string) {
    setSelected(id);
    diagramRef.current?.querySelector<HTMLElement>(`[data-step-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function close() {
    diagramRef.current?.querySelector<HTMLElement>(`[data-step-id="${CSS.escape(selected ?? "")}"]`)?.focus();
    setSelected(undefined);
  }
=======
export function ScopedWorkflow({ graph, initialStep, historical = false }: { graph: ScopedGraph; initialStep?: string; historical?: boolean }) {
  const [selected, setSelected] = useState(initialStep);
  const linkedStep = useRef<HTMLButtonElement>(null);
  useEffect(() => { linkedStep.current?.focus(); }, [initialStep]);
>>>>>>> refs/remotes/central/main
  const layout = useMemo(() => {
    const diagram = new dagre.graphlib.Graph({ multigraph: true });
    diagram.setGraph({ rankdir: "TB", ranksep: 75, nodesep: 60, marginx: 35, marginy: 45 });
    diagram.setDefaultEdgeLabel(() => ({}));
    const ids = new Set(graph.steps.map(step => step.id));
    for (const step of graph.steps) diagram.setNode(`step:${step.id}`, { width: 220, height: 80 });
    for (const step of graph.steps) {
      const exits = [...step.exits, ...(step.error_exit ? [{ label: "On error", to: step.error_exit.to }] : [])];
      exits.forEach((exit, index) => {
        if (exit.to && ids.has(exit.to)) diagram.setEdge(`step:${step.id}`, `step:${exit.to}`, { label: exit.label, width: exit.label.length * 7, height: 20 }, `${step.id}:${index}`);
      });
    }
    dagre.layout(diagram);
    return diagram;
  }, [graph]);
  const step = graph.steps.find(s => s.id === selected);
  return <>
    {historical ? <h3>Saved workflow</h3> : <div className={styles.primer}>
      <p>A run is one saved record with the step it is on.</p>
      <p>It holds a set of named values and at most one pending operation.</p>
      <p>It is saved after every step. Reads are by ID with no version pinning.</p>
<<<<<<< HEAD
    </div>
    <div className={styles.workflowWorkspace}>
    <div className={styles.workflowSteps}>
    {graph.steps.length === 0 ? <p>No compiled steps.</p> : <div ref={diagramRef} className={styles.graphScroll} role="region" aria-label="Workflow diagram" tabIndex={0}>
=======
    </div>}
    {graph.steps.length === 0 ? <p>No compiled steps.</p> : <div className={styles.graphScroll} role="region" aria-label="Workflow diagram" tabIndex={0}>
>>>>>>> refs/remotes/central/main
      <div className={styles.graph} style={{ width: layout.graph().width, height: layout.graph().height }}>
        <svg width={layout.graph().width} height={layout.graph().height} aria-hidden="true">
          {graph.chains.map((chain, index) => {
            const members = chain.steps.map(id => layout.node(`step:${id}`)).filter(Boolean);
            if (!members.length) return null;
            const x = Math.min(...members.map(n => n.x - 125));
            const y = Math.min(...members.map(n => n.y - 65));
            const right = Math.max(...members.map(n => n.x + 125));
            const bottom = Math.max(...members.map(n => n.y + 55));
            return <g key={index}><rect x={x} y={y} width={right - x} height={bottom - y} rx={12} className={styles.chain} /><text x={x + 8} y={y + 18}>{chain.label}</text></g>;
          })}
          {layout.edges().map(edge => {
            const route = layout.edge(edge);
            return <g key={edge.name}><path d={route.points.map((p: { x: number; y: number }, i: number) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ")} /><text x={route.x} y={route.y} textAnchor="middle">{route.label} ↓</text></g>;
          })}
        </svg>
        {graph.steps.map(node => {
          const position = layout.node(`step:${node.id}`);
<<<<<<< HEAD
          return <button key={node.id} className={styles.graphNode} data-step-id={node.id} data-value-related={related.has(node.id)} style={{ left: position.x - 110, top: position.y - 40 }} aria-label={`${node.kind} ${node.title}`} aria-pressed={selected === node.id} onClick={() => setSelected(node.id)}>
            <small>{node.kind}</small><strong>{node.title}</strong>
=======
          return <button key={node.id} ref={node.id === initialStep ? linkedStep : undefined} className={styles.graphNode} style={{ left: position.x - 110, top: position.y - 40 }} aria-pressed={selected === node.id} onClick={() => setSelected(node.id)}>
            <small>{node.kind}</small>{" "}<strong>{node.title}</strong>
>>>>>>> refs/remotes/central/main
          </button>;
        })}
      </div>
    </div>}
    {graph.chains.length > 0 && <ul aria-label="Workflow chains">{graph.chains.map((chain, i) => <li key={i}>{chain.label} ({chain.member}): {chain.steps.join(", ")}</li>)}</ul>}
    {step && <section aria-label="Step details" className={styles.stepDetail}>
      <ScopedStepInspector step={step} values={graph.values} chains={graph.chains} headingRef={heading} onNavigate={navigate} onClose={close} />
    </section>}
    </div>
    <RunValues values={graph.values} selected={valueName} onSelect={setValueName} onNavigate={navigate} />
    </div>
  </>;
}
