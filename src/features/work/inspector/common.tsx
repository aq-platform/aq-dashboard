import { createContext, useContext, useId, useMemo, useState, type ReactNode } from "react";
import { CopyValue, shortId } from "../../decisions/DecisionContext";
import { formatAge } from "../../../components/time/relative";
import { useServerNow } from "../../../components/time/useServerNow";
import { levelLabel } from "../../../api/roleSettings";
import type { RanWith } from "../taskWork";
import styles from "./Inspector.module.css";

/**
 * An identifier with the view's one copy control (spec 0004 item 1). `full` shows the whole value (the task ID
 * chip); otherwise a recognisable short form, with the full value in its title and on the clipboard.
 */
export function IdValue({ id, label, full = false }: { id: string; label: string; full?: boolean }) {
  return <span className={full ? styles.idChip : styles.idValue}>
    <code title={id} data-id={label}>{full ? id : shortId(id)}</code><CopyValue value={id} label={label} />
  </span>;
}

const Now = createContext<string | null>(null);
/** Server time for relative ages, anchored on the task read and advanced monotonically. */
export function ServerNow({ serverTime, children }: { serverTime: string; children: ReactNode }) {
  const receivedAt = useMemo(() => performance.now(), [serverTime]);
  const now = useServerNow({ serverTime, receivedAt }, { tickMs: 30_000 });
  return <Now value={now}>{children}</Now>;
}
/** Server time as an ISO string, or null outside a task view. */
export const useServerClock = () => useContext(Now);
/** "5m ago", with the exact time in its title. */
export function Ago({ at }: { at: string }) {
  const now = useContext(Now);
  return <time dateTime={at} title={at}>{now ? formatAge(now, at) : at}</time>;
}

/** "Not available on this server": a section whose capability isn't advertised never blocks the view (W69). */
export function NotOffered({ what, reason }: { what: string; reason?: string }) {
  return <p className={styles.meta} role="note">{what} not available on this server{reason ? ` · ${reason}` : ""}.</p>;
}

/** AQ's own words, clamped with a "Show more" control when they are long. */
export function LongText({ text }: { text: string }) {
  const id = useId(), [expanded, setExpanded] = useState(false), long = text.length > 512;
  return <>
    <p id={id} className={styles.longText} data-clamped={(long && !expanded) || undefined}>{text}</p>
    {long && <button type="button" className={styles.linkButton} aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(v => !v)}>{expanded ? "Show less" : "Show more"}</button>}
  </>;
}

/** `cancel_requested` → "Cancel requested". */
export const humanize = (value: string) => value.replace(/[_-]+/g, " ").replace(/^./, c => c.toUpperCase());

/** "Ran as developer · Standard · High · claude-opus-5-5 · high reasoning · claude-code"; a value the record lacks is left out. */
export function ranWithText(r: RanWith): string {
  return `Ran as ${[r.role || "an unknown role", r.level && levelLabel(r.level), r.model, r.reasoning && `${r.reasoning} reasoning`, r.harness].filter(Boolean).join(" · ")}`;
}
const ranWithTitle = (r: RanWith) => `Provider ${r.provider || "unknown"} · execution profile ${r.execution_profile || "unknown"}${r.snapshot_digest ? ` · snapshot ${r.snapshot_digest.slice(0, 12)}` : " · from before roles"}`;
/**
 * What an attempt ran with, on one line: role, level, model, reasoning and harness (aq-server spec 0014 §7.1). The
 * provider, execution profile and snapshot are in its title. Old attempts have no such record and show no line.
 */
export function RanWithLine({ ranWith: r }: { ranWith: RanWith }) {
  return <p className={styles.meta} data-ran-with="" title={ranWithTitle(r)}><span>{ranWithText(r)}</span></p>;
}

