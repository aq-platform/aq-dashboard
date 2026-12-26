import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import dagre from "@dagrejs/dagre";
import { useQuery } from "@tanstack/react-query";
import {
  Background, BaseEdge, getViewportForBounds, Handle, MarkerType, Position, ReactFlow,
  type Edge, type EdgeProps, type Node, type NodeProps, type ReactFlowInstance,
} from "@xyflow/react";
import { CircleStop, GitBranch, GitMerge, Hourglass, Maximize, Minus, Play, Plus, Repeat, Terminal, Workflow } from "lucide-react";
import "@xyflow/react/dist/style.css";
import { apiGet } from "../../api/client";
import { adaptDefinitionGraph, DEFINITION_GRAPH_CAPABILITY, type DefinitionGraph, type DefinitionInspection, type GraphStep } from "../../api/adapters/playbookGraph";
import type { Namespace } from "../../api/adapters/playbooks";
import { scopedKey } from "../../api/queryKeys";
import { useScope } from "../../app/scope";
import { useSession } from "../../app/session";
import { ActionButton, Panel } from "../../components/layout/Workspace";
import { PlaybookReadStatus } from "./PlaybookReadStatus";
import { readRetryDelay } from "../../api/retry";
import { capacityBusy, isPlaybookCapacityBusy } from "./playbookReads";
import { useMediaQuery } from "../../components/useMediaQuery";
import { humanize } from "./RunTimeline";
import { PlaybookDescription } from "./PlaybookDescription";
import type { ScopedStep } from "./scopedContracts";
import { adaptScopedGraph } from "../../api/adapters/scopedPlaybookGraph";
import { scopedPlaybooks } from "./scopedPlaybooks";
import { ScopedStepInspector } from "./ScopedStepInspector";
import { RunValues, valueSteps } from "./RunValues";
import { StepInspector } from "./StepInspector";
import styles from "./WorkflowGraph.module.css";

const kinds = {
  invoke: { label: "Command", icon: Terminal },
  decide: { label: "Decision", icon: GitBranch },
  wait: { label: "Wait", icon: Hourglass },
  for_each: { label: "Loop", icon: Repeat },
  call: { label: "Call playbook", icon: Workflow },
  join: { label: "Join", icon: GitMerge },
  return: { label: "Finish", icon: CircleStop },
};
const height = 76;
const minZoom = 0.08;
const graphLabels = { "node.a11yDescription.default": "Press Enter or Space to inspect this step." };
type StepNode = Node<{ step: GraphStep; isStart: boolean; vertical: boolean; valueRelated?: boolean }, "step">;
type PathEdge = Edge<{ path: string; labelX: number; labelY: number }, "path">;

function StepCard({ data: { step, isStart, vertical, valueRelated } }: NodeProps<StepNode>) {
  const { label, icon: Icon } = kinds[step.kind];
  return <div className={styles.card} data-kind={step.kind} data-start={isStart} data-value-related={valueRelated}>
    <Handle className={styles.port} type="target" position={vertical ? Position.Top : Position.Left} />
    <span className={styles.kind}><Icon size={14} aria-hidden />{label}{isStart && <>{" "}<span className={styles.start}><Play size={11} aria-hidden />Start</span></>}</span>{" "}
    <strong title={step.id}>{step.scoped?.title ?? humanize(step.id)}</strong>
    <Handle className={styles.port} type="source" position={vertical ? Position.Bottom : Position.Right} />
  </div>;
}

function TransitionPath({ id, data, markerEnd, style, label }: EdgeProps<PathEdge>) {
  return data && <BaseEdge id={id} path={data.path} markerEnd={markerEnd} style={style}
    label={label} labelX={data.labelX} labelY={data.labelY} labelBgPadding={[5, 3]} labelBgBorderRadius={4}
    labelStyle={{ fill: "var(--color-text)", stroke: "none", fontSize: 13 }}
    labelBgStyle={{ fill: "var(--color-panel)", stroke: "var(--color-border)" }} />;
}
const nodeTypes = { step: StepCard };
const edgeTypes = { path: TransitionPath };

function reachableSteps(graph: DefinitionGraph, start: string) {
  const order = new Set([start]);
  for (const id of order) {
    for (const transition of graph.steps.get(id)!.transitions) order.add(transition.to);
  }
  return order;
}

function transitionGroups(step: GraphStep) {
  // Several outcomes can reach the same step. Show those together on one path.
  const groups = new Map<string, { to: string; labels: string[]; error: boolean }>();
  for (const { to, label, error } of step.transitions) {
    const key = JSON.stringify([to, error]);
    const group = groups.get(key) ?? { to, labels: [], error };
    group.labels.push(humanize(label));
    groups.set(key, group);
  }
  return groups;
}

function transitionLabel(labels: string[]) {
  const fullLabel = labels.join(" / ");
  return fullLabel.length > 22 ? `${fullLabel.slice(0, 21)}…` : fullLabel;
}

function layout(graph: DefinitionGraph, start: string, vertical: boolean) {
  const width = vertical ? 164 : 174;
  const order = graph.values ? new Set(graph.steps.keys()) : reachableSteps(graph, start);
  const diagram = new dagre.graphlib.Graph({ multigraph: true });
  diagram.setGraph({ rankdir: vertical ? "TB" : "LR", ranksep: vertical ? 48 : 46, nodesep: 28, edgesep: 20 });
  // Graphlib stores node names as object keys. Prefix IDs to keep names such as "__proto__" ordinary.
  const nodePrefix = "step:";
  for (const id of order) diagram.setNode(nodePrefix + id, { width, height });
  for (const id of order) {
    const groups = transitionGroups(graph.steps.get(id)!);
    let sequence = 0;
    for (const { to, labels, error } of groups.values()) {
      const label = transitionLabel(labels);
      diagram.setEdge(nodePrefix + id, nodePrefix + to, {
        label, error, width: label.length * 6 + 12, height: 20, labelpos: "c",
      }, JSON.stringify([id, sequence++]));
    }
  }
  dagre.layout(diagram);

  const nodes: StepNode[] = [...order].map(id => {
    const step = graph.steps.get(id)!;
    const { x, y } = diagram.node(nodePrefix + id);
    const isStart = id === start;
    return {
      id, type: "step", position: { x: x - width / 2, y: y - height / 2 }, width, height,
      ariaRole: "button",
      ariaLabel: step.scoped ? `${kinds[step.kind].label} ${isStart ? "Start " : ""}${step.scoped.title}` : undefined,
      data: { step, isStart, vertical },
    };
  });
  const edges: PathEdge[] = diagram.edges().map(edge => {
    const route = diagram.edge(edge) as {
      points: { x: number; y: number }[]; x: number; y: number; label: string; error: boolean;
    };
    const color = route.error ? "var(--color-attention)" : "var(--color-text-secondary)";
    const source = edge.v.slice(nodePrefix.length);
    const target = edge.w.slice(nodePrefix.length);
    return {
      id: edge.name!, source, target, type: "path", label: route.label,
      selectable: false,
      ariaLabel: `${humanize(source)} to ${humanize(target)}: ${route.label}`,
      style: { stroke: color, strokeWidth: 1.5, strokeDasharray: route.error ? "5 4" : undefined },
      markerEnd: { type: MarkerType.ArrowClosed, color },
      data: { path: route.points.map(({ x, y }, index) => `${index === 0 ? "M" : "L"}${x},${y}`).join(" "), labelX: route.x, labelY: route.y },
    };
  });
  const bounds = diagram.graph();
  return { nodes, edges, reachable: order, bounds: { x: 0, y: 0, width: bounds.width!, height: bounds.height! } };
}

type GraphNavigation = {
  focusOnSelect?: boolean;
  initialStep?: string;
  sourceLink?: (step: string) => string;
  onFollowCall?: (step: Extract<ScopedStep, { kind: "call" }>) => void;
};

export function GraphCanvas({ graph, start, vertical, initialStep, sourceLink, onFollowCall, focusOnSelect = false }: { graph: DefinitionGraph; start: string; vertical: boolean } & GraphNavigation) {
  const [stepId, setStep] = useState<string | null>(initialStep ?? null);
  const [valueName, setValueName] = useState<string | null>(null);
  const related = useMemo(() => valueSteps(graph.values?.find(value => value.name === valueName)), [graph.values, valueName]);
  const flow = useRef<ReactFlowInstance<StepNode, PathEdge>>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const canvasSize = useRef({ width: 0, height: 0 });
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const pendingCallFocus = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(pendingCallFocus.current), []);
  const hintId = useId();
  useEffect(() => {
    if (!initialStep) return;
    canvas.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(initialStep)}"]`)?.focus();
  }, [initialStep]);
  const { nodes, edges, reachable, bounds } = useMemo(() => layout(graph, start, vertical), [graph, start, vertical]);
  const selectedNodes = useMemo(() => nodes.map(node => {
    const selected = node.id === stepId;
    return { ...node, selected, data: { ...node.data, valueRelated: related.has(node.id) }, domAttributes: { "aria-pressed": selected } };
  }), [nodes, stepId, related]);
  const step = stepId === null ? undefined : graph.steps.get(stepId);
  const open = Boolean(step);
  const fit = useCallback(() => {
    if (!canvas.current || !flow.current) return;
    const { clientWidth, clientHeight } = canvas.current;
    if (clientWidth && clientHeight) {
      void flow.current.setViewport(getViewportForBounds(bounds, clientWidth, clientHeight, minZoom, 1, 0.09));
    }
  }, [bounds]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const instance = flow.current;
      if (!instance || !canvas.current) return;
      const { clientWidth, clientHeight } = canvas.current;
      const previous = canvasSize.current;
      const unchanged = clientWidth === previous.width && clientHeight === previous.height;
      if (!clientWidth || unchanged) return;
      canvasSize.current = { width: clientWidth, height: clientHeight };
      const node = nodes.find(node => node.id === stepId);
      if (node) {
        const zoom = instance.getZoom();
        const bounds = { ...node.position, width: node.width!, height };
        void instance.setViewport(getViewportForBounds(bounds, clientWidth, clientHeight, zoom, zoom, 0));
      } else {
        fit();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [fit, nodes, stepId]);
  useEffect(() => {
    if (stepId && !pendingCallFocus.current && ((vertical && stepId !== initialStep) || focusHeading.current)) heading.current?.focus({ preventScroll: !vertical });
    focusHeading.current = false;
  }, [vertical, stepId, initialStep]);
  function closeStep() {
    canvas.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(stepId ?? "")}"]`)?.focus();
    setStep(null);
  }
  function goTo(id: string) {
    const node = nodes.find(node => node.id === id);
    if (!node) return;
    if (id === stepId) heading.current?.focus({ preventScroll: !vertical });
    else focusHeading.current = true;
    setStep(id);
    if (flow.current) {
      const zoom = Math.max(0.78, flow.current.getZoom());
      void flow.current.setCenter(node.position.x + node.width! / 2, node.position.y + height / 2, { zoom });
    }
  }
  return <div className={styles.graphContainer}>
    <div className={styles.graphWorkspace} data-scoped={Boolean(graph.values)}>
    <div className={styles.graphLayout} data-inspecting={open}>
      <div className={styles.frame} role="region" aria-label="Workflow diagram" aria-describedby={hintId}>
        <div className={styles.toolbar}>
          <span id={hintId}>Select a step for details</span>
          <div className={styles.controls} role="group" aria-label="Workflow view controls">
            <ActionButton aria-label="Zoom in" title="Zoom in" onClick={() => void flow.current?.zoomIn()}><Plus size={16} aria-hidden /></ActionButton>
            <ActionButton aria-label="Zoom out" title="Zoom out" onClick={() => void flow.current?.zoomOut()}><Minus size={16} aria-hidden /></ActionButton>
            <ActionButton aria-label="Fit view" title="Fit view" onClick={fit}><Maximize size={16} aria-hidden /></ActionButton>
          </div>
        </div>
        <div ref={canvas} className={styles.canvas}>
          <ReactFlow<StepNode, PathEdge> nodes={selectedNodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
            colorMode="dark" minZoom={minZoom} maxZoom={2}
            nodesDraggable={false} nodesConnectable={false} edgesFocusable={false} zoomOnScroll={false} zoomOnDoubleClick={!onFollowCall}
            deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null}
            elevateNodesOnSelect={false} proOptions={{ hideAttribution: true }} ariaLabelConfig={graphLabels}
            onInit={instance => {
              flow.current = instance;
              if (canvas.current) canvasSize.current = { width: canvas.current.clientWidth, height: canvas.current.clientHeight };
              const linked = nodes.find(node => node.id === initialStep);
              if (linked) void instance.setCenter(linked.position.x + linked.width! / 2, linked.position.y + height / 2, { zoom: 0.85 });
              else fit();
            }}
            onNodeClick={(event, node) => {
              clearTimeout(pendingCallFocus.current);
              pendingCallFocus.current = undefined;
              // Keep a phone call node under the pointer for the second click.
              if (vertical && event.detail > 0 && node.data.step.scoped?.kind === "call" && onFollowCall) {
                pendingCallFocus.current = setTimeout(() => {
                  pendingCallFocus.current = undefined;
                  heading.current?.focus();
                }, 450);
              }
              focusHeading.current = Boolean(onFollowCall || focusOnSelect);
              setStep(node.id);
            }}
            onNodeDoubleClick={(_, node) => {
              if (node.data.step.scoped?.kind === "call") {
                clearTimeout(pendingCallFocus.current);
                onFollowCall?.(node.data.step.scoped);
              }
            }}
            onKeyDown={event => {
              const id = (event.target as HTMLElement).closest(".react-flow__node")?.getAttribute("data-id");
              const step = id ? graph.steps.get(id)?.scoped : undefined;
              if (event.key === "Enter" && step?.kind === "call" && onFollowCall) {
                event.preventDefault();
                onFollowCall(step);
              }
            }}
            onNodesChange={changes => {
              const selection = changes.find(change => change.type === "select" && change.selected);
              if (selection?.type === "select") setStep(selection.id);
            }}>
            <Background color="var(--color-border)" gap={17} size={1} />
          </ReactFlow>
        </div>
      </div>
      {step?.scoped ? <ScopedStepInspector step={step.scoped} values={graph.values ?? []} chains={graph.chains ?? []} onNavigate={goTo} onClose={closeStep} headingRef={heading} sourceLink={sourceLink?.(step.id)} onFollowCall={onFollowCall} /> : step && <StepInspector step={step} kind={kinds[step.kind].label} reachable={reachable} headingRef={heading} onClose={closeStep} onNavigate={goTo} />}
    </div>
    {graph.values && <RunValues values={graph.values} selected={valueName} onSelect={setValueName} onNavigate={goTo} />}
    </div>
  </div>;
}

export function GraphWorkspace({ graph, initialEntry, initialStep, historical = false, sourceLink, onFollowCall, focusOnSelect }: { graph: DefinitionGraph; initialEntry?: string; historical?: boolean } & GraphNavigation) {
  const [choice, setChoice] = useState(initialEntry);
  const entry = choice && graph.entries.has(choice) ? choice : graph.entries.keys().next().value!;
  const start = graph.entries.get(entry)!;
  const vertical = useMediaQuery("(max-width: 760px)");
  return <Panel title={historical ? "Saved workflow" : "Compiled workflow"} className={styles.panel}
    actions={graph.entries.size === 1 ? <div className={styles.entry}>Entry point <strong>{humanize(entry)}</strong></div> :
      <label className={styles.entry}>Entry point
        <select value={entry} onChange={event => setChoice(event.target.value)}>
          {[...graph.entries.keys()].map(key => <option value={key} key={key}>{humanize(key)}</option>)}
        </select>
      </label>}>
    <GraphCanvas key={JSON.stringify([entry, vertical, initialStep])} graph={graph} start={start} vertical={vertical} focusOnSelect={focusOnSelect} initialStep={initialStep} sourceLink={sourceLink} onFollowCall={onFollowCall} />
  </Panel>;
}

function GraphStatus({ enabled, query }: { enabled: boolean; query: { isError: boolean; isPending: boolean; failureReason?: Error | null; error: Error | null; refetch(): Promise<unknown> } }) {
  return !enabled ? <p>Compiled graphs are unavailable on this AQ server.</p>
      : query.isError || query.isPending || capacityBusy(query) ?
        <PlaybookReadStatus failureReason={query.failureReason} status={query.isError ? "error" : "pending"} error={query.error} label="the compiled workflow" onRetry={() => void query.refetch()} />
        : <p>No compiled graph was recorded for this version.</p>;
}

function useDefinitionGraph(artifact: string, namespace: Namespace) {
  const [scope] = useScope();
  const { bootstrap, queryContext } = useSession();
  const capability = bootstrap.capability(DEFINITION_GRAPH_CAPABILITY);
  const query = useQuery<DefinitionInspection>({
    enabled: capability.enabled,
    queryKey: scopedKey(queryContext, scope, "playbook-definition-graph", { artifact, namespace }),
    staleTime: query => query.state.data?.graph ? 60_000 : 0,
    retry: (_count, error) => isPlaybookCapacityBusy(error),
    retryDelay: readRetryDelay,
    queryFn: async ({ signal }) => {
      const filter = scope.kind === "project" ? `?${new URLSearchParams({ project_id: scope.project_id })}` : "";
      const raw = await apiGet<unknown>(`/api/playbooks/inspection/definitions/${encodeURIComponent(artifact)}/graph${filter}`, signal);
      return scopedPlaybooks ? adaptScopedGraph(raw, artifact) : adaptDefinitionGraph(raw, artifact, namespace);
    },
  });
  return { capability, query };
}

export function WorkflowGraph({ artifact, namespace, entry, showDescription = false }: {
  artifact: string; namespace: Namespace; entry?: string; showDescription?: boolean;
}) {
  const { capability, query } = useDefinitionGraph(artifact, namespace);
  const inspection = capability.enabled && !query.isError ? query.data : undefined;
  return <>
    {inspection?.graph ? <GraphWorkspace key={artifact} graph={inspection.graph} initialEntry={entry} /> : <Panel title="Compiled workflow">
      <GraphStatus enabled={capability.enabled} query={query} />
    </Panel>}
    {showDescription && inspection?.descriptionMarkdown && <PlaybookDescription markdown={inspection.descriptionMarkdown} />}
  </>;
}
