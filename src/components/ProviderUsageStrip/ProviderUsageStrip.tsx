import { ProviderLimits, canonicalProvider } from "../ProviderLimits/ProviderLimits";
import { useId, useState } from "react";
import type {
  AntigravityWindowView,
  ProviderUsageResult,
  ProviderUsageView,
  QuotaWindowView,
} from "../../api/adapters/providerUsage";
import { Resets } from "./ResetCredits";
import { formatAge, formatUntil } from "../time/relative";
export { WindowSummary, formatPercent } from "./QuotaWindow";
import { WindowSummary, formatPercent } from "./QuotaWindow";
import { FreshnessLabel } from "../QueryStatus/FreshnessLabel";
import styles from "./ProviderUsageStrip.module.css";
import { configuredAccountLabel, configuredAccountStatus, configuredProviderLabel, type ConfiguredProviders } from "../../api/adapters/configuredProviders";

export type ProviderUsageState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "disabled"; reason: string }
  | { status: "configured"; data: ConfiguredProviders; stale: boolean }
  | { status: "configuration-error" }
  | { status: "ready"; data: ProviderUsageResult };

/**
 * Header summary: one entry per provider account with its preferred window. When every entry
 * is fresh, the per-entry ages collapse into one trailing label showing the oldest observation;
 * otherwise each entry keeps its own (stale) freshness. Full facts stay in ProviderUsageStrip.
 */
export function ProviderUsageSummary({ state }: { state: ProviderUsageState }) {
  if (state.status === "configured") return <ConfiguredSummary state={state} />;
  if (state.status === "configuration-error") return <>Provider configuration unavailable</>;
  if (state.status !== "ready") return <>{state.status === "loading" ? "Loading usage…" : "Usage unavailable"}</>;
  if (state.data.providers.length === 0) return <>No provider accounts reported</>;
  return <ReadySummary data={state.data} />;
}

type ConfiguredUsage = Extract<ProviderUsageState, { status: "configured" }>;

function ConfiguredSummary({ state }: { state: ConfiguredUsage }) {
  if (state.data.accounts.length === 0) return <>No providers configured</>;
    return <span className={styles.summary}>{state.data.accounts.slice(0, 2).map(account => <span className={styles.summaryEntry} key={JSON.stringify([account.provider, account.account_reference])} title={`${configuredAccountLabel(account)}: ${configuredAccountStatus(account)}; quota unavailable; startup configuration only`}>
      <span className={styles.summaryName}>{configuredProviderLabel(account)}</span><span className={styles.summaryStatus} data-stale={state.stale || undefined}>{configuredAccountStatus(account)} · quota unavailable</span>
    </span>)}{state.data.accounts.length > 2 && <span>+{state.data.accounts.length - 2}</span>}</span>;
}

function preferredWindow(provider: ProviderUsageView) {
  return provider.windows.find(window => window.id === provider.preferredWindowId);
}

function missingWindow(provider: ProviderUsageView) {
  return provider.windows.length ? "No preferred window reported" : "Usage unavailable";
}

function oldestFreshWindow(rows: { primary?: QuotaWindowView }[]) {
  const shared = rows.every(row => row.primary?.freshness === "fresh");
  const oldest = shared
    ? rows.map(row => row.primary!.observedAt).reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a))
    : null;
  return { shared, oldest };
}

function ReadySummary({ data }: { data: ProviderUsageResult }) {
  const { serverTime } = data;
  const rows = data.providers.map(provider => ({ provider, primary: preferredWindow(provider) }));
  const { shared, oldest } = oldestFreshWindow(rows);
  return <span className={styles.summary} data-shared-freshness={shared || undefined}>
    {rows.map(({ provider, primary }) => <span key={`${provider.providerId}:${provider.accountRef}`} className={styles.summaryEntry}>
      <span className={styles.summaryName} title={`Provider: ${provider.providerId}`}>{provider.accountLabel}</span>
      {primary
        ? <WindowSummary win={primary} serverTime={serverTime} variant="strip" name={provider.accountLabel} />
        : <span className={styles.summaryStatus}>{provider.antigravityQuotaPools?.length ? `${provider.antigravityQuotaPools.length} quota pools` : missingWindow(provider)}</span>}
    </span>)}
    {oldest && <span className={styles.sharedFreshness} title={`Oldest provider observation: ${oldest}`}>Updated {formatAge(serverTime, oldest)}</span>}
  </span>;
}

function PoolWindow({ label, win, serverTime }: { label: string; win: AntigravityWindowView; serverTime: string }) {
  const available = win.freshness === "fresh" && win.remainingPercent !== null;
  return <div className={styles.window}>
    <span>{label} · {available ? `${formatPercent(win.remainingPercent!)} remaining` : "Usage unavailable"}</span>
    <span className={styles.meta}>
      {win.resetsAt ? <>resets <time dateTime={win.resetsAt} title={win.resetsAt}>{formatUntil(serverTime, win.resetsAt)}</time></> : "reset unknown"}
      {" · "}{win.observedAt
        ? <FreshnessLabel serverTime={serverTime} observedAt={win.observedAt} stale={win.freshness === "stale"} />
        : "Observation unavailable"}
    </span>
  </div>;
}

function QuotaPools({ provider, serverTime }: { provider: ProviderUsageView; serverTime: string }) {
  return <ul className={styles.pools} aria-label={`${provider.accountLabel} quota pools`}>
    {provider.antigravityQuotaPools!.map(pool => <li className={styles.entry} key={pool.id}>
      <span className={styles.name}>{pool.label}</span>
      <PoolWindow label="Five-hour" win={pool.fiveHour} serverTime={serverTime} />
      <PoolWindow label="Weekly" win={pool.weekly} serverTime={serverTime} />
    </li>)}
  </ul>;
}

function ProviderEntry({ provider, serverTime }: { provider: ProviderUsageView; serverTime: string }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const primary = preferredWindow(provider);
  const many = provider.windows.length > (primary ? 1 : 0);

  return (
    <div className={styles.entry}>
      <div className={styles.head}>
        <span className={styles.name} title={`Provider: ${provider.providerId}`}>{provider.accountLabel} <span className={styles.providerId}>({provider.providerId})</span></span>
        {many && (
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={open}
            aria-controls={listId}
            aria-label={`${provider.accountLabel}: ${provider.windows.length} windows`}
            onClick={() => setOpen((v) => !v)}
          >
            {provider.windows.length} windows
          </button>
        )}
      </div>
      {primary ? (
        <div className={styles.window} data-testid="quota-primary">
          <WindowSummary win={primary} serverTime={serverTime} />
        </div>
      ) : !provider.antigravityQuotaPools?.length && (
        <span className={styles.unknown}>{missingWindow(provider)}</span>
      )}
      {!!provider.antigravityQuotaPools?.length && <QuotaPools provider={provider} serverTime={serverTime} />}
      <Resets credits={provider.resetCredits} serverTime={serverTime} />
      {many && open && (
        <ul id={listId} className={styles.windows} aria-label={`${provider.accountLabel} usage windows`}>
          {provider.windows.map((w) => (
            <li key={w.id} className={styles.window}>
              <WindowSummary win={w} serverTime={serverTime} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ConfiguredAccounts({ state }: { state: ConfiguredUsage }) {
  return state.data.accounts.length === 0 ? <span className={styles.notice}>No providers configured</span> : <>
        {state.data.accounts.map(account => <div className={styles.entry} key={JSON.stringify([account.provider, account.account_reference])}>
          <span className={styles.name}>{configuredAccountLabel(account)}</span>
          <span className={styles.meta}>{configuredAccountStatus(account)}</span>
          <span className={styles.unknown}>Quota unavailable</span>
        </div>)}
        <span className={styles.notice}>Startup configuration only; authentication and model readiness are not checked.{state.stale && " Configuration refresh unavailable."}</span>
      </>;
}

function UsageNotice({ state }: { state: Exclude<ProviderUsageState, { status: "ready" | "configured" }> }) {
  switch (state.status) {
    case "configuration-error": return <span className={styles.notice}>Provider configuration unavailable</span>;
    case "loading": return <span className={styles.notice}>Loading usage…</span>;
    case "error": return <span className={styles.notice}>Usage unavailable: AQ did not return provider usage</span>;
    case "disabled": return <span className={styles.notice}>Usage unavailable: {state.reason}</span>;
  }
}

function ProviderQuota({ provider, state }: { provider: string; state: ProviderUsageState }) {
  if (state.status === "ready") {
    const accounts = state.data.providers.filter(account => canonicalProvider(account.providerId) === provider);
    if (!accounts.length) return null;
    return <div className={styles.accounts}>{accounts.map(account => <ProviderEntry key={`${account.providerId}:${account.accountRef}`} provider={account} serverTime={state.data.serverTime} />)}</div>;
  }
  if (state.status === "configured") {
    const accounts = state.data.accounts.filter(account => account.provider === provider);
    return accounts.length ? <div className={styles.accounts}><ConfiguredAccounts state={{ ...state, data: { ...state.data, accounts } }} /></div> : null;
  }
  return null;
}

/** Account-scoped provider quota. Unknown is never rendered as zero. */
export function ProviderUsageStrip({ state }: { state: ProviderUsageState }) {
  const partial = state.status === "ready" && state.data.coverage.state !== "complete";
  return (
    <section className={styles.strip} aria-label="Provider usage (account-wide)">
      {state.status !== "ready" && state.status !== "configured" && <UsageNotice state={state} />}
      <ProviderLimits
        providers={state.status === "ready" ? state.data.providers.map(p => canonicalProvider(p.providerId)) : state.status === "configured" ? state.data.accounts.map(a => a.provider) : []}
        renderProvider={provider => <ProviderQuota provider={provider} state={state} />}
      />
      {state.status === "ready" && !state.data.providers.length && <span className={styles.notice}>No provider accounts reported</span>}
      {state.status === "configured" && !state.data.accounts.length && <span className={styles.notice}>No providers configured</span>}
      {partial && <span className={styles.notice}>Some provider accounts are not reported</span>}
    </section>
  );
}
