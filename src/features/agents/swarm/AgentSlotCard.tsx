import { createContext, useContext } from "react";
import { Link, type To } from "react-router";
import type { MachineView } from "../../../api/adapters/swarm";
import { NO_SLOT, SLOT_LABEL, clock, type AgentCard } from "./slots";
import styles from "./Swarm.module.css";

/** The server's time, ticking each second, for the agent cards' clocks. Null where nothing ticks (the clock is then not drawn). */
export const SwarmTime = createContext<string | null>(null);

function slotLabel(slot: number | null) {
  return slot === null ? NO_SLOT : `Slot ${slot}`;
}

export type AgentSlotCardProps = {
  agent: AgentCard;
  provider?: string | null;
  state?: MachineView["state"] | null;
  slot?: number | null;
  over?: boolean;
  tooltip?: string | null;
  /** Whether to show worker slot / node placement information (shown in Swarm tree; hidden on Overview). */
  showNodeInfo?: boolean;
  /** Navigation target when rendered as a link card on Overview. */
  to?: To;
  /** Rendered as a button inside the Swarm tree (React Flow handles focus). */
  asButton?: boolean;
  tabIndex?: number;
};

/**
 * Shared running-task slot card used by both the Agents Swarm tree and the Overview running-tasks grid.
 * Set `showNodeInfo={false}` on Overview to omit slot/node placement while keeping identical styling and live timer.
 */
export function AgentSlotCard({
  agent,
  provider = null,
  state = null,
  slot = null,
  over = false,
  tooltip = null,
  showNodeInfo = true,
  to,
  asButton = false,
  tabIndex,
}: AgentSlotCardProps) {
  const elapsed = clock(useContext(SwarmTime), agent.startedAt);
  const showSlot = showNodeInfo && (slot !== null || over);
  const commonProps = {
    className: styles.card,
    "data-kind": "agent",
    "data-state": state ?? undefined,
    "data-over": (showNodeInfo && over) || undefined,
    "data-phase": agent.phase,
    "data-level": agent.level ?? "none",
    "data-provider": provider ?? undefined,
    title: tooltip ?? undefined,
  };
  const body = <>
    <span className={styles.title} data-part="title">{agent.title}</span>
    {/* Title first and large, then role and level with the phase and the clock, then model and effort. */}
    {" "}<span className={styles.foot}>
      <span className={styles.what}>{agent.who}</span>
      {agent.phase !== "running" && <>{" "}<span className={styles.phase}>{SLOT_LABEL[agent.phase]}</span></>}
      {elapsed && <span className={styles.clock} data-clock={elapsed} aria-hidden="true" />}
    </span>
    {" "}<span className={styles.sub}>{agent.what}</span>
    {/* The slot is the card's first line on screen and the last words of its name. */}
    {showSlot && <>{" "}<span className={styles.slot}>{slotLabel(slot)}</span></>}
  </>;

  if (to !== undefined) return <Link to={to} {...commonProps}>{body}</Link>;
  if (asButton) return <button type="button" {...commonProps} tabIndex={tabIndex}>{body}</button>;
  return <div {...commonProps}>{body}</div>;
}
