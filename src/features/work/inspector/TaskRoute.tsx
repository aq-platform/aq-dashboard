import { useState, type ReactNode } from "react";
import { ApiError } from "../../../api/client";
import { levelLabel } from "../../../api/roleSettings";
import { routeHarnessLabel, routeProviderLabel, useTaskRoutes, type RouteReport, type TaskRouteEntry, type TaskRouteView, type TaskRouting } from "../taskRouting";
import { humanize, useServerClock } from "./common";
import styles from "./Inspector.module.css";

/** `standard-high` → "Standard · High", the owner's words for a route's class: the level's id (Settings → Intelligence). */
export const classLabel = levelLabel;
/** How long ago `sinceMs` (epoch milliseconds) was by the server clock; null while that clock is unknown. */
export function elapsed(now: string | null, sinceMs: number): string | null {
  const ms = now === null ? NaN : Date.parse(now) - sinceMs;
  if (!Number.isFinite(ms)) return null;
  if (ms < 60_000) return "under 1 min";
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min`;
  if (ms < 48 * 3_600_000) return `${Math.floor(ms / 3_600_000)} h`;
  return `${Math.floor(ms / 86_400_000)} d`;
}
export function routePreferenceSummary(route: TaskRouteView): string {
  const harnesses = (route.prefer_harnesses ?? route.prefer).filter(id => !route.required_harnesses?.includes(id));
  const providers = (route.prefer_providers ?? []).filter(id => !route.required_providers?.includes(id));
  return [
    harnesses.length > 0 ? `Preferred harness: ${harnesses.map(routeHarnessLabel).join(", then ")}` : "",
    providers.length > 0 ? `Preferred provider: ${providers.map(routeProviderLabel).join(", then ")}` : "",
  ].filter(Boolean).join(" · ");
}

function routeSummary(route: TaskRouteView) {
  return [
    route.required_harnesses?.length && `Required harness: ${route.required_harnesses.map(routeHarnessLabel).join(" or ")}`,
    route.required_providers?.length && `Required provider: ${route.required_providers.map(routeProviderLabel).join(" or ")}`,
    routePreferenceSummary(route),
  ].filter(Boolean).join(" · ");
}

type RouteContext = { taskId: string; routing: TaskRouting; attempt?: string; version?: string };

/**
 * Where the task stands in routing (spec 0011 §8): "Waiting for routing" with how long it has waited, or its route:
 * class, lane, preferences and reasons. Shown only when the work read has a `routing` object. `lead` (the task's role)
 * shares the first line; preferences, who set it and, where there is room, the "Why" disclosure share the second
 * (density 2026-11-17).
 */
export function TaskRoute({ lead, ...context }: RouteContext & { lead?: ReactNode }) {
  const { routing } = context;
  const now = useServerClock(), how = routing.since_ms === undefined ? null : elapsed(now, routing.since_ms), route = routing.route;
  if (routing.state === "unrouted") return null;
  if (routing.state === "waiting" || !route) return <div className={styles.reasons} data-task-route="waiting">
    <div className={styles.statusLine}>{lead}<p><strong>Waiting for routing</strong>{how && <> · <span>{how}</span></>}</p></div>
    <div className={styles.statusLine}>
      <p className={styles.meta}>AQ needs a route before it can offer this task.</p>
      <RouteHistory {...context} />
    </div>
  </div>;
  const summary = routeSummary(route);
  return <div className={styles.reasons} data-task-route="routed">
    <div className={styles.statusLine}>{lead}<p><span className={styles.meta}>Route</span> <strong>{classLabel(route.class)}</strong>{route.lane && <span> · lane {route.lane}</span>}</p></div>
    <div className={styles.statusLine}>
      <p className={styles.meta}>{summary && `${summary} · `}Set by {route.source === "owner" ? "the owner" : "the router"}{how && ` · ${how} ago`}</p>
      <RouteHistory {...context} />
    </div>
  </div>;
}

function Qualification({ policy }: { policy: NonNullable<TaskRouteView["qualification"]> }) {
  const locality = { balanced: "Balanced inference", prefer_local: "Local inference preferred", local_only: "Local inference required" };
  return <>
    <p>{humanize(policy.risk)} risk · {locality[policy.locality]}</p>
    {policy.capabilities.length > 0 && <p>Required capabilities · {policy.capabilities.join(", ")}</p>}
  </>;
}

/** Each route the task has had with the reasons for it. Owner-only: when the read is refused (403) nothing shows. */
function RouteEntry({ entry, now }: { entry: TaskRouteEntry; now: string | null }) {
  const how = elapsed(now, entry.at_ms);
  const summary = entry.route && routeSummary(entry.route);
  return <li>
    <p><strong>{entry.route ? classLabel(entry.route.class) : "Route cleared"}</strong>{entry.route && <> · {entry.route.source === "owner" ? "owner" : "router"}</>}{how && <span className={styles.meta}> · {how} ago</span>}</p>
    {summary && <p className={styles.meta}>{summary}</p>}
    {entry.route?.qualification && <Qualification policy={entry.route.qualification} />}
    {entry.route && entry.route.reasons.length > 0 && <ul>{entry.route.reasons.map((reason, i) => <li key={i} data-route-reason={reason.code}>{reason.detail}</li>)}</ul>}
  </li>;
}

type Selection = NonNullable<RouteReport["selection"]>;
function agentName({ harness, provider, model }: NonNullable<Selection["selected"]>) {
  const agent = harness === "unavailable" ? "" : routeHarnessLabel(harness);
  const name = routeProviderLabel(provider);
  const identity = agent.startsWith(name + " ") ? agent : !agent || name.startsWith(agent) ? name : `${agent} · ${name}`;
  return `${identity} · ${model}`;
}

function AgentSelection({ selection, now }: { selection: Selection; now: string | null }) {
  const how = elapsed(now, selection.at_ms);
  return <div className={styles.selection}>
    <p><strong>{selection.selected ? `Selected ${agentName(selection.selected)}` : "No agent selected"}</strong>
      {how && <span className={styles.meta}> · {how} ago</span>}</p>
    {selection.reason && <p>{selection.reason}</p>}
    {selection.excluded.length > 0 && <>
      <strong>Excluded candidates</strong>
      <ul aria-label="Excluded candidates">{selection.excluded.map((row, i) =>
        <li key={i}><strong>{agentName(row)}</strong> · {row.reason}</li>)}</ul>
    </>}
  </div>;
}

function Report({ context, data, now }: { context: RouteContext; data: RouteReport; now: string | null }) {
  const { selection, unrouted, items } = data;
  const waiting = context.routing.state === "waiting";
  const current = selection && selection.attempt_id === context.attempt
    && selection.route_sequence === context.routing.route?.sequence && selection.route_sequence === items[0]?.sequence;
  const refusal = waiting && unrouted && String(unrouted.task_version) === context.version ? unrouted : null;
  return <>
    {current && <AgentSelection selection={selection} now={now} />}
    {waiting && (refusal ? <div className={styles.selection}>
      <strong>{humanize(refusal.outcome)}</strong>
      {refusal.reasons.map((reason, i) => <p key={i} data-route-reason={reason.code}>{reason.detail}</p>)}
    </div> : <p className={styles.meta}>No explanation recorded for this task version.</p>)}
    {items.length ? <ol aria-label="Route history">{items.map(entry => <RouteEntry key={entry.sequence} entry={entry} now={now} />)}</ol>
      : !waiting && <p className={styles.meta}>No route history recorded.</p>}
  </>;
}

function RouteHistory(context: RouteContext) {
  const [open, setOpen] = useState(false), now = useServerClock(), query = useTaskRoutes(context.taskId, open);
  if (query.error instanceof ApiError && query.error.status === 403) return null;
  return <details className={styles.routeHistory} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{context.routing.state === "waiting" ? "Why it’s waiting" : "Why this route"}</summary>
    {open && (query.isError || !query.data ?
      <p className={styles.meta} role={query.isError ? "alert" : "status"}>{query.isError ? "The route history could not be read." : "Reading the route history…"}</p>
      : <Report context={context} data={query.data} now={now} />)}
  </details>;
}
