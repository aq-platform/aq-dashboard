import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { AgentSlotCard, SwarmTime } from "./AgentSlotCard";
import { NO_SLOT, type SwarmCardData } from "./graph";
import styles from "./Swarm.module.css";

export { BusEdge, SlotFrame } from "./SwarmEdges";
export { SwarmTime };

const fill = (percent: number) => (percent > 85 ? "#d55" : percent > 65 ? "#db4" : "#3a9");
const PILL = new Set(["waitingAgent"]);
const handle = { opacity: 0, pointerEvents: "none" as const };

function slotLabel(slot: number | null) {
  return slot === null ? NO_SLOT : `Slot ${slot}`;
}

function CardSlot({ data }: { data: SwarmCardData }) {
  const beyondNode = data.over && data.kind !== "node";
  if (data.slot === null && !beyondNode) return null;
  return <><span className={styles.slot} aria-hidden="true">{slotLabel(data.slot)}</span>{" "}</>;
}

function CardMeters({ data }: { data: SwarmCardData }) {
  if (!data.meters) return null;
  return (
    <span className={styles.meters} data-stale={data.stale || undefined} aria-hidden="true">
      {data.meters.map(m => (
        <span key={m.label} className={styles.meter} data-label={m.label} data-value={`${m.percent}%`}>
          <span className={styles.bar}><i style={{ width: `${Math.min(100, m.percent)}%`, background: fill(m.percent) }} /></span>
        </span>
      ))}
    </span>
  );
}

function CardDescription({ data }: { data: SwarmCardData }) {
  return <>
    {data.sub && <>{" "}<span className={styles.sub} aria-hidden="true">{data.sub}</span></>}
    {data.reason && <>{" "}<span className={styles.reason} aria-hidden="true">{data.reason}</span></>}
  </>;
}

function cardName(data: SwarmCardData) {
  return data.meters ? `${data.ariaLabel}, ${data.meters.map(m => `${m.label} ${m.percent}%`).join(", ")}` : data.ariaLabel;
}

function cardAppearance(data: SwarmCardData) {
  const common = {
    className: styles.card,
    "data-kind": data.kind, "data-state": data.state, "data-machine-kind": data.machineKind,
    "data-over": data.over || undefined, title: data.tooltip ?? undefined,
  };
  if (PILL.has(data.kind)) {
    return { ...common, className: `${styles.card} ${styles.pill}`, "data-class": data.intelligenceClass ?? "none",
      "data-provider": data.provider, title: data.tooltip ?? data.label };
  }
  return common;
}

/** React Flow custom node "card": one button per tree object, named by its aria label. */
export function SwarmCard({ data }: NodeProps<Node<SwarmCardData>>) {
  const agent = data.agent;
  return (
    <>
      {data.kind !== "server" && <Handle type="target" position={Position.Top} isConnectable={false} style={handle} />}
      {/* An agent card is named by its text, so a card the canvas clips in part still reads as its name; every other
          card's text is drawn for the eye and its name is its label. The clock is drawn by CSS from an attribute (as the
          meters are), so no name changes every second. */}
      {agent ? (
        <AgentSlotCard
          agent={agent}
          provider={data.provider}
          state={data.state}
          slot={data.slot}
          over={data.over}
          tooltip={data.tooltip}
          showNodeInfo
          asButton
          tabIndex={-1}
        />
      ) : (
        <button type="button" {...cardAppearance(data)}
          tabIndex={-1}
          aria-label={cardName(data)}>
          <CardSlot data={data} />
          <span className={styles.title} data-part="title" aria-hidden="true">{data.label}</span>
          <CardDescription data={data} />
          <CardMeters data={data} />
        </button>
      )}
      {!["agent", "free", "held", "waitingAgent"].includes(data.kind) && <Handle type="source" position={Position.Bottom} isConnectable={false} style={handle} />}
    </>
  );
}
