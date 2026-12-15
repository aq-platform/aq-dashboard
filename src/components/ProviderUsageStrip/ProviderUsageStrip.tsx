import { providerLabel } from "../../api/providerLabels";
import { ProviderLimits, canonicalProvider } from "../ProviderLimits/ProviderLimits";
import { useId, useState } from "react";
import { hasUnlimitedQuota } from "../../api/adapters/providerUsage";
import type {
  AntigravityWindowView,
  ProviderUsageResult,
  ProviderUsageView,
  QuotaWindowView,
} from "../../api/adapters/providerUsage";
import { Resets } from "./ResetCredits";
import { formatAge, formatUntil } from "../time/relative";
export { WindowSummary, formatPercent } from "./QuotaWindow";
import { QuotaBar, WindowSummary } from "./QuotaWindow";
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

function UnlimitedQuota() {
  return <>
    <span className={styles.figure}>
      <QuotaBar name="OpenCode · Unlimited quota · 0% used · 100% available" value={0} text="0% used · 100% available" level="normal" />
      <span className={styles.percent} aria-hidden>0% used</span>
    </span>
    <span className={styles.meta}>Unlimited · 100% available</span>
  </>;
}

function ConfiguredSummary({ state }: { state: ConfiguredUsage }) {
  const accounts = state.data.accounts;
  if (accounts.length === 0) return <>No providers configured</>;
  const visible = accounts.filter((account, index) => index < 2 || hasUnlimitedQuota(account.provider, account.account_reference));
  return <span className={styles.summary}>{visible.map(account => {
    const unlimited = hasUnlimitedQuota(account.provider, account.account_reference);
    const status = configuredAccountStatus(account);
    return <span className={styles.summaryEntry} key={JSON.stringify([account.provider, account.account_reference])}
      title={`${configuredAccountLabel(account)} · ${status} · startup configuration only`}>
      <span className={styles.summaryName}>{configuredProviderLabel(account)}</span>
      {unlimited ? <UnlimitedQuota/> : <span className={styles.summaryStatus} data-stale={state.stale || undefined}>{status} · quota unavailable</span>}
    </span>;
  })}{accounts.length > visible.length && <span>+{accounts.length - visible.length}</span>}</span>;
}

function preferredWindow(provider: ProviderUsageView) {
  return provider.windows.find(window => window.id === provider.preferredWindowId);
}

function missingWindow(provider: ProviderUsageView) {
  return provider.windows.length ? "No preferred window reported" : "Usage unavailable";
}

function oldestFreshWindow(rows: { primary?: QuotaWindowView }[]) {
  const shared = rows.length > 0 && rows.every(row => row.primary?.freshness === "fresh");
  const oldest = shared
    ? rows.map(row => row.primary!.observedAt).reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a))
    : null;
  return { shared, oldest };
}

function ReadySummary({ data }: { data: ProviderUsageResult }) {
  const { serverTime } = data;
  const rows = data.providers.map(provider => ({
    provider, primary: preferredWindow(provider), unlimited: hasUnlimitedQuota(provider.providerId, provider.accountRef),
  }));
  const { shared, oldest } = oldestFreshWindow(rows.filter(row => !row.unlimited));
  return <span className={styles.summary} data-shared-freshness={shared || undefined}>
    {rows.map(({ provider, primary, unlimited }) => {
      const key = `${provider.providerId}:${provider.accountRef}`;
      if (!unlimited && !primary && provider.antigravityQuotaPools?.some(pool => measured(pool.fiveHour) || measured(pool.weekly))) {
        return <PoolSummary key={key} provider={provider}/>;
      }
      return <span key={key} className={styles.summaryEntry}>
        <span className={styles.summaryName}>{unlimited ? "OpenCode" : provider.accountLabel}</span>
        {unlimited ? <UnlimitedQuota/> : primary
          ? <WindowSummary win={primary} serverTime={serverTime} variant="strip" name={provider.accountLabel} />
          : <span className={styles.summaryStatus}>{missingWindow(provider)}</span>}
      </span>;
    })}
    {oldest && <span className={styles.sharedFreshness} title={`Oldest provider observation: ${oldest}`}>Updated {formatAge(serverTime, oldest)}</span>}
  </span>;
}

function measured(win: AntigravityWindowView): win is AntigravityWindowView & { remainingPercent: number } {
  return win.freshness === "fresh" && win.remainingPercent !== null;
}

/** Preserve fractional balances. A partial window must not look full or empty. */
function precisePercent(value: number) {
  if (value > 0 && value < 0.01) return "<0.01%";
  if (value < 100 && value > 99.99) return ">99.99%";
  return `${Number(value.toFixed(2))}%`;
}

type PoolReading = { account: string; group: string; period: "Five-hour" | "Weekly"; win: AntigravityWindowView };

function PoolUsage({ account, group, period, win, compact = false }: PoolReading & { compact?: boolean }) {
  if (!measured(win)) return <span className={styles.unknown}>{compact ? "Unavailable" : `${period} · Usage unavailable`}</span>;
  // The provider reports the remaining percentage of this exact window.
  // Derive usage before rounding, and preserve the original balance for comparison.
  const value = 100 - win.remainingPercent;
  const percent = precisePercent(value);
  const text = `${percent} used · ${precisePercent(win.remainingPercent)} remaining`;
  const level = value >= 80 ? "high" : "normal";
  return <span className={styles.figure}>
    <QuotaBar value={value} name={`${account} · ${group} · ${period} · ${text}`} text={text} level={level}/>
    <span className={styles.percent} data-level={level} aria-hidden>{compact ? percent : `${period} · ${text}`}</span>
  </span>;
}

function PoolSummary({ provider }: { provider: ProviderUsageView }) {
  const pools = provider.antigravityQuotaPools!;
  const account = provider.accountLabel;
  return <span className={styles.poolSummary}>
    <span className={styles.summaryName}>{account}<span className="visually-hidden"> {pools.length} quota {pools.length === 1 ? "pool" : "pools"}</span></span>
    <span className={styles.poolHead}>5h used</span>
    <span className={styles.poolHead}>Week used</span>
    {pools.map(pool => <span key={pool.id} className={styles.poolRow}>
      <span>{pool.label}</span>
      <PoolUsage account={account} group={pool.label} period="Five-hour" win={pool.fiveHour} compact/>
      <PoolUsage account={account} group={pool.label} period="Weekly" win={pool.weekly} compact/>
    </span>)}
  </span>;
}

function PoolWindow({ win, serverTime, ...source }: PoolReading & { serverTime: string }) {
  return <div className={styles.window}>
    <PoolUsage {...source} win={win}/>
    <span className={styles.meta}>
      {win.resetsAt && <>resets <time dateTime={win.resetsAt} title={win.resetsAt}>{formatUntil(serverTime, win.resetsAt)}</time> · </>}
      {win.observedAt
        ? <FreshnessLabel serverTime={serverTime} observedAt={win.observedAt} stale={win.freshness === "stale"} />
        : "Observation unavailable"}
    </span>
  </div>;
}

function QuotaPools({ provider, serverTime }: { provider: ProviderUsageView; serverTime: string }) {
  return <ul className={styles.pools} aria-label={`${provider.accountLabel} quota pools`}>
    {provider.antigravityQuotaPools!.map(pool => <li className={styles.entry} key={pool.id}>
      <span className={styles.name}>{pool.label}</span>
      <PoolWindow account={provider.accountLabel} group={pool.label} period="Five-hour" win={pool.fiveHour} serverTime={serverTime} />
      <PoolWindow account={provider.accountLabel} group={pool.label} period="Weekly" win={pool.weekly} serverTime={serverTime} />
    </li>)}
  </ul>;
}

function ProviderEntry({ provider, serverTime, heading }: { provider: ProviderUsageView; serverTime: string; heading: boolean }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (hasUnlimitedQuota(provider.providerId, provider.accountRef)) {
    return <div className={styles.entry}>
      {heading && <span className={styles.name}>OpenCode</span>}
      <div className={styles.window} data-testid="quota-primary"><UnlimitedQuota/></div>
    </div>;
  }
  const primary = preferredWindow(provider);
  const many = provider.windows.length > (primary ? 1 : 0);

  return (
    <div className={styles.entry}>
      {(heading || many) && <div className={styles.head}>
        {heading && <span className={styles.name}>{provider.accountLabel}</span>}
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
      </div>}
      {primary ? (
        <div className={styles.window} data-testid="quota-primary">
          <WindowSummary win={primary} serverTime={serverTime} />
        </div>
      ) : !provider.antigravityQuotaPools?.length && (
        <span className={styles.unknown}>{missingWindow(provider)}</span>
      )}
      {!!provider.antigravityQuotaPools?.length && <QuotaPools provider={provider} serverTime={serverTime} />}
      {(!provider.antigravityQuotaPools?.length || provider.resetCredits?.observedAt) && <Resets credits={provider.resetCredits} serverTime={serverTime} />}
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

function ConfiguredAccounts({ state, hasSlider }: { state: ConfiguredUsage; hasSlider: boolean }) {
  return state.data.accounts.length === 0 ? <span className={styles.notice}>No providers configured</span> : <>
        {state.data.accounts.map(account => <div className={styles.entry} key={JSON.stringify([account.provider, account.account_reference])}>
          {(!hasSlider || state.data.accounts.length > 1 || configuredAccountLabel(account) !== configuredProviderLabel(account)) && <span className={styles.name}>{configuredAccountLabel(account)}</span>}
          <span className={styles.meta}>{configuredAccountStatus(account)}</span>
          {hasUnlimitedQuota(account.provider, account.account_reference) ? <UnlimitedQuota/> : <span className={styles.unknown}>Quota unavailable</span>}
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

function ProviderQuota({ provider, state, hasSlider }: { provider: string; state: ProviderUsageState; hasSlider: boolean }) {
  if (state.status === "ready") {
    const accounts = state.data.providers.filter(account => canonicalProvider(account.providerId) === provider);
    if (!accounts.length) return null;
    return <div className={styles.accounts}>{accounts.map(account => <ProviderEntry key={`${account.providerId}:${account.accountRef}`} provider={account} heading={!hasSlider || accounts.length > 1 || account.accountLabel !== providerLabel(provider)} serverTime={state.data.serverTime} />)}</div>;
  }
  if (state.status === "configured") {
    const accounts = state.data.accounts.filter(account => account.provider === provider);
    return accounts.length ? <div className={styles.accounts}><ConfiguredAccounts hasSlider={hasSlider} state={{ ...state, data: { ...state.data, accounts } }} /></div> : null;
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
        renderProvider={(provider, hasSlider) => <ProviderQuota provider={provider} state={state} hasSlider={hasSlider} />}
      />
      {state.status === "ready" && !state.data.providers.length && <span className={styles.notice}>No provider accounts reported</span>}
      {state.status === "configured" && !state.data.accounts.length && <span className={styles.notice}>No providers configured</span>}
      {partial && <span className={styles.notice}>Some provider accounts are not reported</span>}
    </section>
  );
}
