import { useMemo } from "react";
import { adaptScopedGraph } from "../../api/adapters/scopedPlaybookGraph";
import type { ScopedGraph, ScopedStep } from "./scopedContracts";
import { GraphWorkspace } from "./WorkflowGraph";

/** Library and artifact inspection share the current node renderer and controls. */
export function ScopedWorkflow({ graph, initialStep, historical = false, sourceLink, onFollowCall }: { graph: ScopedGraph; initialStep?: string; historical?: boolean; sourceLink?: (step: string) => string; onFollowCall?: (step: Extract<ScopedStep, { kind: "call" }>) => void }) {
  const adapted = useMemo(() => adaptScopedGraph(graph, graph.artifact).graph!, [graph]);
  return <><GraphWorkspace focusOnSelect graph={adapted} initialStep={initialStep} historical={historical} sourceLink={sourceLink} onFollowCall={onFollowCall} />
    {graph.chains.length > 0 && <ul aria-label="Workflow chains">{graph.chains.map((chain, i) => <li key={i}>{chain.label} ({chain.member}): {chain.steps.join(", ")}</li>)}</ul>}
  </>;
}
