import { useId, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isHttpClientError, ApiError } from "../../api/client";
import { queryKey } from "../../api/queryKeys";
import { FALLBACK_REASONS, SELECTION_COUNT_KEYS, problemsOf, problemText, ROLE_SETTINGS, saveSelectionDefaults, useSelectionDefaults, type Fence, type FallbackReason, type Problem, type SelectionDefaults as Defaults, type UnknownCost } from "../../api/roleSettings";
import { useSession } from "../../app/session";
import { ActionButton } from "../../components/layout/Workspace";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { useIntelligenceDraft } from "./IntelligenceDrafts";
import { TASK_ROUTE_PREFERENCES } from "../work/taskRouting";
import styles from "./ProfileDocuments.module.css";

const REASON_LABELS: Record<FallbackReason, string> = {
  missing_credentials: "Credentials are missing", unavailable: "The model is unavailable", unsupported: "The worker does not support it",
  stale_unknown: "Availability is stale or unknown", policy_denied: "Policy denies it",
};
/** Each whole-number value, flattened (the backoff's two waits included), with its label and the server's bounds. */
const NUMBERS = [
  ["max_attempts", "Attempts per task", "How many attempts a task may have (1 to 32).", false],
  ["max_uncharged_continuations", "Attempts that don’t count", "Attempts stopped by you or by AQ, lost, or never started that a task may have before one counts as a normal attempt.", false],
  ["observation_max_age_ms", "Oldest availability reading used (ms)", "Between 1 s and 1 h.", true],
  ["launch_deadline_ms", "Launch deadline (ms)", "How long after its grant an attempt’s agent has to start. After that AQ ends the attempt as not started and offers the task again. Above zero, at most 24 h.", true],
  ["initial_delay_ms", "First wait after repeated launch failures (ms)", "The wait after the second launch failure in a row. It doubles with each further failure. Above zero.", true],
  ["max_delay_ms", "Longest wait between launch retries (ms)", "At least the first wait.", true],
  ["max_never_granted_offers", "Offers no worker takes", "How many offers of a task may expire without a worker taking them before the task is held (at least 1).", false],
  ["max_wake_attempts", "Launches before a waiting session stops being woken", "How many launches a task may have used for its waiting session to still be woken (at least 1).", false],
  ["max_wake_lineage_elapsed_ms", "Longest time a waiting session is woken (ms)", "Time since the task’s first offer within which its waiting session is still woken. Above zero.", true],
] as const;
type NumberKey = typeof NUMBERS[number][0] | "max_cost_microunits";
const BACKOFF_KEYS = ["initial_delay_ms", "max_delay_ms"] as const;
/** The form's text for each value; numbers stay text until saved so a half-typed value is not lost. */
type Draft = Pick<Defaults, "fallback_on" | "allow_unknown_availability" | "unknown_cost" | "require_complete_accounting" | "require_hard_cost_enforcement"> & Record<NumberKey | "currency", string>;
const toDraft = ({ launch_retry_backoff, max_cost_microunits, currency, ...d }: Defaults): Draft => ({
  fallback_on: d.fallback_on, allow_unknown_availability: d.allow_unknown_availability, unknown_cost: d.unknown_cost,
  require_complete_accounting: d.require_complete_accounting, require_hard_cost_enforcement: d.require_hard_cost_enforcement,
  ...Object.fromEntries(SELECTION_COUNT_KEYS.map(key => [key, String(d[key])])) as Record<typeof SELECTION_COUNT_KEYS[number], string>,
  initial_delay_ms: String(launch_retry_backoff.initial_delay_ms), max_delay_ms: String(launch_retry_backoff.max_delay_ms),
  max_cost_microunits: max_cost_microunits === null ? "" : String(max_cost_microunits), currency: currency ?? "" });
const whole = (value: string) => /^\d{1,15}$/.test(value);
/** The values to send, every key the server holds, or what to fix first. Bounds are the server's to judge; only what cannot be sent is caught here. */
function toDefaults(draft: Draft): Defaults | string {
  if (!NUMBERS.every(([key]) => whole(draft[key]))) return "Enter every count and time as a whole number.";
  if (draft.max_cost_microunits !== "" && !whole(draft.max_cost_microunits)) return "Enter the cost limit as a whole number, or leave it empty for no limit.";
  const counts = Object.fromEntries(SELECTION_COUNT_KEYS.map(key => [key, Number(draft[key])])) as Record<typeof SELECTION_COUNT_KEYS[number], number>;
  return { ...counts, fallback_on: FALLBACK_REASONS.filter(reason => draft.fallback_on.includes(reason)), allow_unknown_availability: draft.allow_unknown_availability, unknown_cost: draft.unknown_cost,
    require_complete_accounting: draft.require_complete_accounting, require_hard_cost_enforcement: draft.require_hard_cost_enforcement,
    launch_retry_backoff: Object.fromEntries(BACKOFF_KEYS.map(key => [key, Number(draft[key])])) as Defaults["launch_retry_backoff"],
    max_cost_microunits: draft.max_cost_microunits === "" ? null : Number(draft.max_cost_microunits), currency: draft.currency.trim() === "" ? null : draft.currency.trim() };
}
function duration(ms: string): string {
  if (!whole(ms)) return "";
  const n = Number(ms), units: [number, string][] = [[3_600_000, "h"], [60_000, "min"], [1000, "s"]];
  const unit = units.find(([size]) => n >= size);
  return unit ? `${(n / unit[0]).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${unit[1]}` : `${n} ms`;
}
type Pending = Fence & { selection_defaults: Defaults };

/** The one selection policy every level starts from. A level overrides single values in its own document. */
export function SelectionDefaults() {
  const { bootstrap, queryContext } = useSession();
  const taskPreferences = bootstrap.capability(TASK_ROUTE_PREFERENCES).enabled;
  const client = useQueryClient();
  const query = useSelectionDefaults();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [retry, setRetry] = useState<Pending | null>(null);
  const id = useId();
  const saved = query.data;
  const current = draft ?? (saved ? toDraft(saved.selection_defaults) : null);
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(toDraft(saved.selection_defaults));
  const edit = (patch: Partial<Draft>) => { if (current) { setDraft({ ...current, ...patch }); setNotice(null); setError(null); setProblems([]); setRetry(null); } };
  async function send(request: Pending): Promise<boolean> {
    if (saving) return false;
    setSaving(true); setNotice(null); setError(null); setProblems([]); setRetry(null);
    try {
      await saveSelectionDefaults(request);
      // Levels are compiled with these defaults, so every read of these Settings is refreshed.
      void client.invalidateQueries({ queryKey: queryKey(queryContext, ROLE_SETTINGS, {}).slice(0, 5) });
      await query.refetch();
      setDraft(null); setNotice("Saved.");
      return true;
    } catch (failure) {
      const status = failure instanceof ApiError ? failure.status : undefined;
      if (status === 409) { await query.refetch(); setError("The defaults changed since you opened them. Your edits are kept. Save again to replace the saved values, or discard your changes."); }
      else if (isHttpClientError(failure)) {
        const found = problemsOf(failure);
        if (found.length) setProblems(found); else setError(failure.serverMessage ?? "AQ refused these defaults.");
      } else { setRetry(request); setError("The save could not be confirmed. Your edits are kept. Retrying sends the same save again; AQ applies it once."); }
      return false;
    } finally { setSaving(false); }
  }
  async function save(): Promise<boolean> {
    if (!draft || !saved) return true;
    if (!dirty) return true;
    const values = toDefaults(draft);
    if (typeof values === "string") { setError(values); return false; }
    return send({ selection_defaults: values, expected_revision: saved.revision, operation_id: crypto.randomUUID() });
  }
  const coordinator = useIntelligenceDraft({ id: "selection-defaults", label: "selection defaults", dirty, locked: saving, save, order: 35 });
  const locked = saving || coordinator.saving;
  const number = (key: NumberKey, label: string, hint: string, optional = false) => current && <div key={key} className={styles.field}>
    <label htmlFor={`${id}-${key}`}>{label}</label>
    <input id={`${id}-${key}`} type="text" inputMode="numeric" value={current[key]} disabled={locked} aria-describedby={`${id}-${key}-hint`} aria-invalid={!(whole(current[key]) || (optional && current[key] === ""))} onChange={event => edit({ [key]: event.target.value.trim() })} />
    <span id={`${id}-${key}-hint`} className={styles.note}>{hint}</span>
  </div>;
  const check = (key: "allow_unknown_availability" | "require_complete_accounting" | "require_hard_cost_enforcement", label: string) => current && <label className={styles.switch}>
    <input type="checkbox" checked={current[key]} disabled={locked} onChange={event => edit({ [key]: event.target.checked })} />{label}</label>;
  return <section className={styles.documents} aria-labelledby={`${id}-heading`}>
    <div className={styles.toolbar}><div><h3 id={`${id}-heading`}>Selection defaults</h3>
      <p className={styles.meta}>How AQ picks among a level’s candidates and when it moves on to the next one. Every level uses these values unless its own document states another under “## Selection”.</p></div></div>
    {!saved || !current ? <QueryStatus status={query.isError ? "error" : "pending"} error={query.error} label="selection defaults" onRetry={() => void query.refetch()} /> : <div className={styles.form}>
      <div className={styles.fields}>
        {NUMBERS.map(([key, label, hint, time]) => number(key, label, time && whole(current[key]) ? `${duration(current[key])} · ${hint}` : hint))}
        <div className={styles.field}><label htmlFor={`${id}-unknown-cost`}>When a candidate’s cost is unknown</label>
          <select id={`${id}-unknown-cost`} value={current.unknown_cost} disabled={locked} onChange={event => edit({ unknown_cost: event.target.value as UnknownCost })}>
            <option value="allow_bounded">Allow it, within the limits</option><option value="deny">Do not use it</option>
          </select></div>
        {number("max_cost_microunits", "Cost limit (millionths of the currency)", "Leave empty for no cost limit.", true)}
        <div className={styles.field}><label htmlFor={`${id}-currency`}>Currency of the cost limit</label>
          <input id={`${id}-currency`} type="text" value={current.currency} maxLength={3} disabled={locked} aria-describedby={`${id}-currency-hint`} spellCheck={false} onChange={event => edit({ currency: event.target.value.toUpperCase() })} />
          <span id={`${id}-currency-hint`} className={styles.note}>Three letters, such as USD. Given together with the cost limit.</span></div>
      </div>
      <fieldset className={styles.group} aria-describedby={taskPreferences ? `${id}-queue-fallback` : undefined}>
        <legend>Move on to the next candidate when</legend>
        {taskPreferences && <p id={`${id}-queue-fallback`} className={styles.meta}>
          Queued tasks can try another eligible provider when a preference can’t be met.
        </p>}
        <div className={styles.choices}>{FALLBACK_REASONS.map(reason => <label key={reason} className={styles.switch}>
          <input type="checkbox" checked={current.fallback_on.includes(reason)} disabled={locked} onChange={event => edit({ fallback_on: event.target.checked ? [...current.fallback_on, reason] : current.fallback_on.filter(item => item !== reason) })} />{REASON_LABELS[reason]}</label>)}</div>
      </fieldset>
      <fieldset className={styles.group}><legend>Availability and cost</legend>
        <div className={styles.choices}>
          {check("allow_unknown_availability", "Use a candidate whose availability is unknown")}
          {check("require_complete_accounting", "Require complete cost accounting")}
          {check("require_hard_cost_enforcement", "Require the cost limit to be enforced")}
        </div>
      </fieldset>
      <div className={styles.actions}>
        <ActionButton aria-label="Save selection defaults" disabled={locked || !dirty} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</ActionButton>
        {dirty && <ActionButton disabled={locked} onClick={() => { setDraft(null); setError(null); setProblems([]); setRetry(null); }}>Discard changes</ActionButton>}
        {retry && <ActionButton disabled={locked} onClick={() => void send(retry)}>Retry save</ActionButton>}
        {notice && <span className={styles.success} role="status">{notice}</span>}
      </div>
      {error && <p className={styles.warning} role="alert">{error}</p>}
      {problems.length > 0 && <div className={styles.problems} role="alert"><p>AQ did not save these defaults:</p><ul>{problems.map((problem, i) => <li key={i}>{problemText(problem)}</li>)}</ul></div>}
    </div>}
  </section>;
}
