import { useEffect, useMemo, useRef, useState } from "react";
import dagre from "@dagrejs/dagre";
import type { ScopedGraph } from "./scopedContracts";
import styles from "./ScopedLibrary.module.css";

export function ScopedWorkflow({ graph, initialStep, historical = false }: { graph: ScopedGraph; initialStep?: string; historical?: boolean }) {
  const [selected, setSelected] = useState(initialStep);
  const linkedStep = useRef<HTMLButtonElement>(null);
  useEffect(() => { linkedStep.current?.focus(); }, [initialStep]);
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
    </div>}
    {graph.steps.length === 0 ? <p>No compiled steps.</p> : <div className={styles.graphScroll} role="region" aria-label="Workflow diagram" tabIndex={0}>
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
          return <button key={node.id} ref={node.id === initialStep ? linkedStep : undefined} className={styles.graphNode} style={{ left: position.x - 110, top: position.y - 40 }} aria-pressed={selected === node.id} onClick={() => setSelected(node.id)}>
            <small>{node.kind}</small>{" "}<strong>{node.title}</strong>
          </button>;
        })}
      </div>
    </div>}
    {graph.chains.length > 0 && <ul aria-label="Workflow chains">{graph.chains.map((chain, i) => <li key={i}>{chain.label} ({chain.member}): {chain.steps.join(", ")}</li>)}</ul>}
    {step && <section aria-label="Step details" className={styles.stepDetail}>
      <h3>{step.title}</h3>
      <p>{step.kind} · {step.id}</p>
      <p>{step.reference.summary_markdown} {step.reference.url && <a href={step.reference.url}>Step reference</a>}</p>
      <ul>{step.exits.map((exit, i) => <li key={i}>{exit.label}: {exit.to ? <button onClick={() => setSelected(exit.to!)}>{exit.to}</button> : exit.ends_run ? "Ends run" : "No next step"}</li>)}</ul>
      <details><summary>Compiled step</summary><pre>{JSON.stringify(step.raw, null, 2)}</pre></details>
    </section>}
  </>;
}
