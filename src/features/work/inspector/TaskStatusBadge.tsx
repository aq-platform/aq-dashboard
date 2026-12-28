import { ChevronDown } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import type { UseQueryResult } from "@tanstack/react-query";
import type { GraphEnvelope } from "../../../api/adapters/humanGraph";
import { HOST_DECISIONS } from "../../../api/adapters/hostDecisions";
import { ActionButton } from "../../../components/layout/Workspace";
import { useServerNow } from "../../../components/time/useServerNow";
import { useOnline } from "../../../components/useOnline";
import { useSession } from "../../../app/session";
import { StatusIcon } from "../StatusIcon";
import type { TaskWork } from "../taskWork";
import { taskHoldStatus } from "./taskHoldStatus";
import { badgeText, blockerName, statusReason } from "./taskStatusLabels";
import { LongText, humanize } from "./common";
import styles from "./Inspector.module.css";
import holdStyles from "./TaskStatusBadge.module.css";

type WorkQuery = UseQueryResult<GraphEnvelope<TaskWork>, unknown>;
type Hold = NonNullable<ReturnType<typeof taskHoldStatus>>;

export function StatusBadge({ query, lifecycle, ended, search }: {
  query: WorkQuery; lifecycle: string | null; ended: string | null; search: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const fallback = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const online = useOnline();
  const work = query.data?.data;
  const serverTime = query.data?.observed_at;
  const timed = !!work?.holdObservation || work?.recovery?.next_check_at_ms != null || !!work?.reasons.some(reason => reason.next_check_at_ms != null);
  const anchor = useMemo(() => timed && serverTime ? { serverTime, receivedAt: performance.now() } : undefined, [timed, serverTime, query.dataUpdatedAt]);
  const serverNow = useServerNow(anchor, { tickMs: 5_000 });
  const now = Date.parse(serverNow ?? serverTime ?? "");
  const hold = work && serverTime && taskHoldStatus(work, ended, Date.parse(serverTime), now, query.isError || !online);
  const { status, label } = badgeText(work, lifecycle, ended);
  const reason = statusReason(work?.state, work);
  const attrs = { "data-status": status, "data-readiness": work?.reported, "data-task-status": "" };

  return <>
    {hold ? <button {...attrs} ref={button} type="button" className={`${styles.statusChip} ${holdStyles.trigger}`}
      data-tone={hold.status.tone} aria-label={`Status: ${hold.status.label}`} aria-haspopup="dialog" aria-controls={id}
      onClick={() => { dialog.current?.showModal(); setOpen(true); }}>
      <span>{hold.status.label}</span>
      <ChevronDown size={16} aria-hidden="true" />
    </button> : <p {...attrs} ref={fallback} tabIndex={-1} className={styles.statusChip}>
      <StatusIcon status={status} decorative size={16} />
      <span className={styles.statusText}><span className="visually-hidden">Status: </span>{label}{reason && <span className={styles.reason}> · {reason}</span>}</span>
    </p>}
    {(hold || open) && <dialog id={id} ref={dialog} className={holdStyles.dialog} aria-labelledby={`${id}-title`}
      onClose={() => { setOpen(false); (button.current ?? fallback.current)?.focus(); }}>
      <header className={holdStyles.header}>
        <h2 id={`${id}-title`}>Task status</h2>
        <ActionButton onClick={() => dialog.current?.close()}>Close</ActionButton>
      </header>
      <p role="status" aria-atomic="true" className={holdStyles.summary}>{hold ? hold.status.label : label}</p>
      {hold && work && <HoldDetails hold={hold} work={work} now={now} search={search} close={() => dialog.current?.close()} />}
      <footer className={holdStyles.footer}>
        <ActionButton aria-disabled={query.isFetching || !online} onClick={() => {
          if (!query.isFetching && online) void query.refetch();
        }}>{query.isFetching ? "Refreshing status…" : "Refresh status"}</ActionButton>
      </footer>
    </dialog>}
  </>;
}

const timeFormat = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", dateStyle: "medium", timeStyle: "long" });

function Time({ at }: { at?: number | null }) {
  if (at == null) return <>Unavailable</>;
  const date = new Date(at);
  return <time dateTime={date.toISOString()}>{timeFormat.format(date)}</time>;
}

function Schedule({ label, at, now, current }: { label: string; at?: number | null; now: number; current: boolean }) {
  if (at == null) return <><dt>Next scheduled {label}</dt><dd>{at === null && current ? "None scheduled" : "Unavailable"}</dd></>;
  if (at > now && current) return <><dt>Next scheduled {label}</dt><dd><Time at={at} /></dd></>;
  return <><dt>Next scheduled {label}</dt><dd>Unavailable</dd><dt>Last reported {label} time</dt><dd><Time at={at} /></dd></>;
}

function HoldDetails({ hold, work, now, search, close }: { hold: Hold; work: TaskWork; now: number; search: string; close(): void }) {
  const { status, last, evidence } = hold;
  const primary = status.reason ?? last?.reason;
  const secondary = work.reasons.filter(reason => reason !== primary);
  const description = hold.message ?? (status.label === "Waiting for result capture"
    ? "The holding attempt has ended. AQ has not reported a captured result for it."
    : "No further status evidence is available.");
  return <>
    <dl className={holdStyles.facts}>
      <dt>What happened</dt><dd>{hold.explanation && <p>{hold.explanation}</p>}
        {last && last.label !== "Progress unconfirmed" && <p>Last reported status · {last.label}</p>}
        <LongText text={description} />
      </dd>
      <dt>{hold.recovery ? "Recovery owner" : "Next actor"}</dt>
      <dd>{(hold.recovery ? hold.recoveryOwner : status.actor) ?? "Unavailable"}</dd>
      {hold.recovery && <>
        <dt>Current action</dt><dd>{hold.recovery.action ? humanize(hold.recovery.action) : "Unavailable"}</dd>
      </>}
      <dt>Implementation finished</dt><dd><Time at={hold.finishedAt} /></dd>
      {hold.recovery?.blocked_since_ms != null && <><dt>Blocked since</dt><dd><Time at={hold.recovery.blocked_since_ms} /></dd></>}
      {hold.recovery?.last_progress_at_ms != null && <><dt>Last progress</dt><dd><Time at={hold.recovery.last_progress_at_ms} /></dd></>}
      {hold.recovery?.last_checked_at_ms != null
        ? <><dt>Last evidence check</dt><dd><Time at={hold.recovery.last_checked_at_ms} /></dd></>
        : <><dt>Last observation</dt><dd><Time at={hold.observedAt} /></dd></>}
      <Schedule label="check" at={hold.checkAt} now={now} current={!hold.explanation} />
      {(hold.retryAt !== undefined || evidence?.code?.startsWith("recovery_")) &&
        <Schedule label="retry" at={hold.retryAt} now={now} current={!hold.explanation} />}
      {hold.checks && <><dt>Required checks</dt><dd>{hold.checks}</dd></>}
      {hold.queuePosition !== undefined && <><dt>Queue position</dt><dd>#{hold.queuePosition}</dd></>}
    </dl>
    <HoldLinks hold={hold} work={work} search={search} close={close} />
    {secondary.length > 0 && <section className={holdStyles.secondary} aria-label="Other reported reasons">
      <h3>Other reported reasons</h3>
      <ul>{secondary.map((reason, index) => <li key={`${reason.code}:${index}`}><LongText text={reason.message} /></li>)}</ul>
    </section>}
  </>;
}

function HoldLinks({ hold, work, search, close }: { hold: Hold; work: TaskWork; search: string; close(): void }) {
  const { bootstrap } = useSession();
  const evidence = hold.evidence;
  const sourceReason = hold.status.reason ?? hold.last?.reason;
  const session = evidence?.recovery_session_id ?? (work.execution && sourceReason?.attempt_id === work.execution.attempt_id ? work.execution.session_id : null);
  const decisionId = hold.recovery ? hold.recovery.open_decision?.id : evidence?.decision_id;
  const decisionKind = hold.recovery ? hold.recovery.open_decision?.kind : evidence?.decision_kind;
  const decisionSearch = new URLSearchParams(search);
  if (decisionKind === "playbook") decisionSearch.set("kind", "playbook");
  const pr = evidence?.pr_url;
  const explicitBlocker = evidence?.dependency_task_id;
  const links = [
    ...(pr ? [<a key="pr" href={pr} target="_blank" rel="noopener noreferrer">Open PR <span className="visually-hidden">(opens in a new tab)</span></a>] : []),
    ...(decisionId && decisionKind && bootstrap.capability(decisionKind === "playbook" ? HOST_DECISIONS : "decisions.read").enabled ? [
      <Link key="decision" to={{ pathname: `/decisions/${decisionId}`, search: decisionSearch.toString() }} onClick={close}>Open decision</Link>,
    ] : []),
    ...hold.blockers.map(b => <Link key={b.edge_id} to={{ pathname: `/work/${b.id}`, search }} onClick={close}>{blockerName(b)}</Link>),
    ...(explicitBlocker && !hold.blockers.some(b => b.id === explicitBlocker) ? [
      <Link key="dependency" to={{ pathname: `/work/${explicitBlocker}`, search }} onClick={close}>Open blocking task</Link>,
    ] : []),
    ...(session && bootstrap.capability("sessions.read").enabled ? [
      <Link key="recovery" to={{ pathname: `/agents/${session}`, search }} onClick={close}>{evidence?.recovery_session_id ? "Open recovery attempt" : "Open holding attempt"}</Link>,
    ] : []),
  ];
  return links.length ? <ul className={holdStyles.links} aria-label="Status evidence">{links.map(link => <li key={link.key}>{link}</li>)}</ul> : null;
}
