import { Link } from "react-router";
import type { SwarmView } from "../../api/adapters/swarm";
import { scopeSearch, useScope } from "../../app/scope";
import { useSession } from "../../app/session";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { formatAge, formatElapsed } from "../../components/time/relative";
import { useOverviewSwarm } from "./Infrastructure";
import styles from "./Overview.module.css";

/** One task an attempt is executing now, as the swarm read lists it. */
export type RunningTask = {
  attemptId: string; task: { id: string; title: string }; project: { id: string; label: string };
  startedAt: string; lastOutputAt: string | null; worker: string; route: string | null;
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
    }];
  })));
  // Longest-running first; ties keep a stable order.
  return rows.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.attemptId.localeCompare(b.attemptId));
}

function RunningRow({ row, serverTime, canOpenWork }: { row: RunningTask; serverTime: string; canOpenWork: boolean }) {
  const search = scopeSearch({ kind: "project", project_id: row.project.id });
  return <li className={styles.runningRow} data-running-task={row.task.id}>
    <span className={styles.runningTitle}>
      {canOpenWork ? <Link to={{ pathname: `/work/${encodeURIComponent(row.task.id)}`, search }}>{row.task.title}</Link> : row.task.title}
    </span>
    <span className={styles.meta}>
      {row.project.label} · running {formatElapsed(serverTime, row.startedAt)} ·{" "}
      {row.lastOutputAt ? `last activity ${formatAge(serverTime, row.lastOutputAt)}` : "activity not reported"}
      {" · "}{row.worker}{row.route && ` · ${row.route}`}
    </span>
  </li>;
}

/** The compact list of executing tasks at the top of Work in motion. */
export function RunningTasks() {
  const { bootstrap } = useSession();
  const [scope] = useScope();
  const { capability, swarm } = useOverviewSwarm();
  const canOpenWork = bootstrap.capability("tasks.read").enabled;
  if (!capability.enabled) return null;
  const project = scope.kind === "project" ? scope.project_id : undefined;
  return <section className={styles.runningSection} aria-labelledby="running-tasks-heading">
    <h3 id="running-tasks-heading">Running now</h3>
    {!swarm.data ? <QueryStatus status={swarm.isError ? "error" : "pending"} error={swarm.error} label="running tasks" onRetry={() => void swarm.refetch()} />
      : <RunningList rows={runningTasks(swarm.data.view, project)} serverTime={swarm.data.view.serverTime} canOpenWork={canOpenWork} />}
  </section>;
}

function RunningList({ rows, serverTime, canOpenWork }: { rows: RunningTask[]; serverTime: string; canOpenWork: boolean }) {
  if (!rows.length) return <p className={styles.meta} role="status">No tasks are running right now.</p>;
  return <ul className={styles.runningList} aria-label="Running tasks">
    {rows.map(row => <RunningRow key={row.attemptId} row={row} serverTime={serverTime} canOpenWork={canOpenWork} />)}
  </ul>;
}
