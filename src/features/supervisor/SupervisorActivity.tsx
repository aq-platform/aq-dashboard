import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { describeActivity, readSupervisorActivity, type SupervisorActivity as Activity } from "../../api/supervisorActivity";
import { isProtectedReadFailure, ApiError } from "../../api/client";
import { queryKey } from "../../api/queryKeys";
import { useSession } from "../../app/session";
import { PANEL_READ } from "../../app/sessionAccess";
import { ActionButton } from "../../components/layout/Workspace";
import { formatAge } from "../../components/time/relative";
import styles from "./SupervisorConversation.module.css";

/** Bounded poll while the chat is shown; react-query also pauses it while the document is hidden. */
export const ACTIVITY_POLL_MS = 5000;
const TICK_MS = 10_000;
type Read = { value: Activity; receivedAt: number };

/** Server time now: the last response's server_time_ms plus monotonic time since it arrived (never the local wall clock). */
function serverNow(read: Read) { return read.value.server_time_ms + Math.max(0, performance.now() - read.receivedAt); }

/** Re-renders for relative times, and exactly when the observation passes fresh_until_ms. */
function useActivityClock(read: Read | undefined) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!read) return;
    let timer = 0;
    const schedule = () => {
      const untilStale = read.value.fresh_until_ms - serverNow(read);
      timer = window.setTimeout(() => { setTick(tick => tick + 1); schedule(); }, untilStale >= 0 ? Math.min(TICK_MS, untilStale + 1) : TICK_MS);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [read]);
  return read ? serverNow(read) : null;
}

const iso = (ms: number) => new Date(ms).toISOString();
function Age({ now, at }: { now: number; at: number }) {
  return <time dateTime={iso(at)} title={iso(at)}>{formatAge(iso(now), iso(at))}</time>;
}

function failureText(error: Error) {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return "Supervisor activity is not available to you.";
  if (error instanceof ApiError && error.status === 404) return "Supervisor activity is not available for this supervisor.";
  return "Supervisor activity could not be read.";
}

export function SupervisorActivityIndicator({ conversationId, projectId, visible }: { conversationId: string | undefined; projectId: string | null; visible: boolean }) {
  const { queryContext } = useSession();
  const query = useQuery({
    enabled: visible && !!conversationId,
    queryKey: queryKey(queryContext, "supervisor-activity", { conversationId, projectId }),
    queryFn: async ({ signal }): Promise<Read> => ({ value: await readSupervisorActivity({ conversationId: conversationId!, projectId }, signal), receivedAt: performance.now() }),
    retry: false, staleTime: 0, gcTime: 0, meta: PANEL_READ,
    // A refusal or contract mismatch does not change by asking again; other failures keep polling.
    refetchInterval: current => isProtectedReadFailure(current.state.error) ? false : ACTIVITY_POLL_MS,
    refetchIntervalInBackground: false,
  });
  const now = useActivityClock(query.data);
  const read = query.data;
  return <section className={styles.activity} aria-label="Supervisor activity" data-supervisor-activity="">
    {!read && query.isPending && <p role="status" className={styles.activityNote}>Loading supervisor activity…</p>}
    {read && now !== null && <ActivityState read={read} now={now} />}
    {query.isError && <p role="status" className={styles.activityNote}>{failureText(query.error)}{" "}
      {!isProtectedReadFailure(query.error) && <ActionButton disabled={query.isFetching} onClick={() => void query.refetch()}>Retry activity</ActionButton>}</p>}
  </section>;
}

function ActivityState({ read, now }: { read: Read; now: number }) {
  const { value } = read;
  const view = describeActivity(value, now);
  return <>
    <p className={styles.activityLine} data-activity-state={view.state} data-activity={value.activity} data-confident={view.confident || undefined}>
      <span className={styles.activityDot} aria-hidden="true" />
      <span role="status">{view.label}</span>
      {view.state !== "no_session" && <span className={styles.activityMeta}>
        {view.state === "stale" && <> · stale</>}
        {value.phase && <> · phase {value.phase}</>}
        {" · observed "}<Age now={now} at={value.observed_at_ms} />
      </span>}
    </p>
    {value.recent_actions.length === 0 ? <p className={styles.activityNote}>No recent actions.</p> : <details className={styles.activityActions}>
      <summary>Recent actions ({value.recent_actions.length})</summary>
      <ol aria-label="Recent supervisor actions">
        {value.recent_actions.map((action, index) => <li key={`${action.at_ms}:${index}`}>
          <code>{action.command_name}</code> · {action.outcome} · <Age now={now} at={action.at_ms} />
        </li>)}
      </ol>
    </details>}
  </>;
}
