import { useContext, useMemo } from "react";
import type { AgentView, SwarmView } from "../../api/adapters/swarm";
import { scopeSearch, useScope } from "../../app/scope";
import { useSession } from "../../app/session";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { formatAge } from "../../components/time/relative";
import { useServerNow, type ServerAnchor } from "../../components/time/useServerNow";
import { AgentSlotCard, SwarmTime } from "../agents/swarm/AgentSlotCard";
import { SLOT_LABEL, agentCard, agentCardState } from "../agents/swarm/slots";
import { useAgentFacts } from "../agents/swarm/useAgentFacts";
import { useOverviewSwarm } from "./Infrastructure";
import styles from "./Overview.module.css";

/** One task an attempt is executing now, as the swarm read lists it. */
export type RunningTask = {
  attemptId: string; task: { id: string; title: string }; project: { id: string; label: string };
  startedAt: string; lastOutputAt: string | null; worker: string; route: string | null;
  agent: AgentView;
};

/**
 * Tasks with a live, started attempt. The swarm read lists an agent row only while its attempt
 * holds a worker slot; a row counts as running once it has a task and a start time and is not
 * still starting. Held or queued work is the read's `waiting` list and never appears here.
 */
export function runningTasks(swarm: SwarmView, project?: string): RunningTask[] {
  const rows = swarm.machines.flatMap(machine => machine.nodes.flatMap(node => node.agents.flatMap(agent => {
    if (!agent.task || !agent.startedAt || agent.phase === "starting") return [];
    if (project && agent.project.id !== project) return [];
    return [{
      attemptId: agent.attemptId, task: agent.task, project: agent.project, startedAt: agent.startedAt,
      lastOutputAt: agent.lastOutputAt ?? null, worker: node.name, route: agent.routingProfile?.displayName ?? null,
      agent,
    }];
  })));
  // Longest-running first; ties keep a stable order.
  return rows.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.attemptId.localeCompare(b.attemptId));
}

function RunningCard({ row, canOpenWork }: { row: RunningTask; canOpenWork: boolean }) {
  const now = useContext(SwarmTime);
  const card = agentCard(row.agent);
  const phase = card.phase === "running" ? null : SLOT_LABEL[card.phase];
  const tooltip = [card.title, row.project.label, card.who, phase, card.what].filter(Boolean).join(" · ");
  const to = canOpenWork
    ? { pathname: `/work/${encodeURIComponent(row.task.id)}`, search: scopeSearch({ kind: "project", project_id: row.project.id }) }
    : undefined;
  return (
    <li data-running-task={row.task.id}>
      <AgentSlotCard
        agent={card}
        provider={row.agent.provider}
        state={agentCardState(row.agent, card.phase)}
        tooltip={tooltip}
        showNodeInfo={false}
        to={to}
      />
      <span className={styles.meta}>
        {row.project.label} · {now && row.lastOutputAt ? `last activity ${formatAge(now, row.lastOutputAt)}` : "activity not reported"}
      </span>
    </li>
  );
}

/** The responsive grid of executing tasks at the top of Work in motion. */
export function RunningTasks({ now }: { now?: () => number } = {}) {
  const { bootstrap } = useSession();
  const [scope] = useScope();
  const { capability, swarm } = useOverviewSwarm();
  const enriched = useAgentFacts(swarm.data?.view);
  const serverTime = swarm.data?.serverTime;
  const updatedAt = swarm.dataUpdatedAt;
  const anchor = useMemo<ServerAnchor | undefined>(
    () => (serverTime ? { serverTime, receivedAt: (now ? now() : performance.now()) - (Date.now() - updatedAt) } : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [serverTime, updatedAt],
  );
  const time = useServerNow(anchor, { tickMs: 1000, ...(now ? { now } : {}) });
  const canOpenWork = bootstrap.capability("tasks.read").enabled;
  if (!capability.enabled) return null;
  const project = scope.kind === "project" ? scope.project_id : undefined;
  return <section className={styles.runningSection} aria-labelledby="running-tasks-heading">
    <h3 id="running-tasks-heading">Running now</h3>
    {!enriched ? <QueryStatus status={swarm.isError ? "error" : "pending"} error={swarm.error} label="running tasks" onRetry={() => void swarm.refetch()} />
      : <SwarmTime.Provider value={time ?? enriched.serverTime}>
        <RunningGrid rows={runningTasks(enriched, project)} canOpenWork={canOpenWork} />
      </SwarmTime.Provider>}
  </section>;
}

function RunningGrid({ rows, canOpenWork }: { rows: RunningTask[]; canOpenWork: boolean }) {
  if (!rows.length) return <p className={styles.meta} role="status">No tasks are running right now.</p>;
  return <ul className={styles.runningGrid} aria-label="Running tasks">
    {rows.map(row => <RunningCard key={row.attemptId} row={row} canOpenWork={canOpenWork} />)}
  </ul>;
}
