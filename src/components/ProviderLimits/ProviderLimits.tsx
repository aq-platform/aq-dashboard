import { memberProvider, providerLabel } from "../../api/providerLabels";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useProviderSettings } from "../../api/providerSettings";
import { adaptConfiguredProviders } from "../../api/adapters/configuredProviders";
import { apiGet } from "../../api/client";
import { queryKey } from "../../api/queryKeys";
import type { SwarmSettings } from "../../api/swarmSettings";
import { useSession } from "../../app/session";
import { useProviderUsage } from "../../app/useProviderUsage";
import { ProviderBurn } from "../../features/agents/swarm/ProviderBurn";
import { useLimitDrafts } from "./useLimitDrafts";
import styles from "./ProviderLimits.module.css";

type Drafts = Record<string, number | null>;
type Membership = { configuredProviders?: string[]; addedProviders?: string[]; usageProviders: string[] };
type LimitError = NonNullable<ReturnType<typeof useLimitDrafts>["error"]>;
type Props = { compact?: boolean; providers?: string[]; renderProvider?: (provider: string, hasSlider: boolean) => ReactNode };
export const canonicalProvider = (provider: string) => provider === "codex" ? "openai" : provider === "claude" ? "anthropic" : provider;

function useProviderMembership(): Membership {
  const { queryContext, bootstrap } = useSession();
  const membership = useProviderSettings(bootstrap.capability("providers.configured.read").enabled);
  const configured = useQuery({
    queryKey: queryKey(queryContext, "configured-provider-accounts", { contract: "human-provider-accounts-1" }),
    queryFn: async ({ signal }) => adaptConfiguredProviders(await apiGet<unknown>("/api/human/provider-accounts", AbortSignal.any([signal, AbortSignal.timeout(15_000)]))),
    enabled: bootstrap.capability("providers.configured.read").enabled, retry: false, refetchInterval: 60_000,
  });
  const { state } = useProviderUsage();
  return {
    configuredProviders: configured.isError ? undefined : configured.data?.accounts.filter(account => account.enabled).map(account => account.provider),
    addedProviders: membership.isError ? undefined : membership.data?.providers,
    usageProviders: state.status === "ready" ? state.data.providers.map(provider => canonicalProvider(provider.providerId)) : [],
  };
}

export function ProviderLimits(props: Props) {
  const { queryContext } = useSession();
  return <Limits key={`${queryContext.principalId}:${queryContext.authorizationRevision}`} {...props} />;
}

function providerNames(config: SwarmSettings, membership: Membership) {
  const limits = config.provider_limits ?? [];
  const cells = [...config.cells, ...config.unclassified];
  const names = new Set([
    ...limits.map(item => item.provider),
    ...cells.filter(cell => hasActivity(cell) || !membership.configuredProviders || membership.configuredProviders.includes(memberProvider(cell.provider))).map(cell => cell.provider),
    ...(membership.configuredProviders ?? []), ...(membership.addedProviders ?? []), ...membership.usageProviders,
  ]);
  // A pool of a listed provider (Antigravity's Claude-and-GPT) is listed with it.
  for (const cell of cells) if (names.has(memberProvider(cell.provider))) names.add(cell.provider);
  return [...names];
}
function hasActivity(cell: { running: number | null; waiting: number | null }) {
  return (cell.running ?? 0) > 0 || (cell.waiting ?? 0) > 0;
}
function activeCount(provider: string, config: SwarmSettings, failed: boolean) {
  const cells = config.cells.filter(cell => cell.provider === provider);
  if (failed || !cells.length) return null;
  if (cells.some(cell => cell.running === null)) return null;
  const unclassified = config.unclassified.filter(item => item.provider === provider);
  return [...cells, ...unclassified].reduce((sum, cell) => sum + cell.running!, 0);
}
function limitLabel(limit: number | null) {
  if (limit === null) return "No limit";
  return `${limit} concurrent${limit === 0 ? " · paused" : ""}`;
}
type DraftState = ReturnType<typeof useLimitDrafts>;
function providerLimit(provider: string, config: SwarmSettings, drafts: Drafts) {
  const saved = config.provider_limits?.find(item => item.provider === provider)?.limit ?? null;
  const limit = Object.hasOwn(drafts, provider) ? drafts[provider]! : saved;
  const sliderMax = Math.max(32, saved ?? 0, limit ?? 0) + 1;
  return { limit, sliderMax };
}
function ProviderSlider({ provider, config, membership, draft }: { provider: string; config: SwarmSettings; membership: Membership; draft: DraftState }) {
  const { settings, drafts, finishChange, change } = draft;
  const removed = membership.addedProviders !== undefined && !membership.addedProviders.includes(memberProvider(provider));
  const { limit, sliderMax } = providerLimit(provider, config, drafts);
  const active = activeCount(provider, config, settings.isError);
  return <div className={styles.provider}>
    <div className={styles.heading}><strong>{providerLabel(provider)}{removed ? " · removed" : ""}</strong><span>{limitLabel(limit)}</span></div>
    <input type="range" aria-label={`${providerLabel(provider)} concurrent agents`} aria-valuetext={limit === null ? "No limit" : undefined} min="0" max={sliderMax} step="1" value={limit ?? sliderMax} disabled={removed || settings.isError} onChange={event => { const value = Number(event.currentTarget.value); change(provider, value === sliderMax ? null : value); }} onPointerUp={finishChange} onKeyUp={finishChange} />
    <div className={styles.burn}><ProviderBurn provider={provider} proposedLimit={limit} active={active} /></div>
  </div>;
}
const ERROR_TEXT: Record<LimitError, string> = {
  unknown: "Update outcome unknown.", conflict: "Limits changed elsewhere. Reload to review your changes.",
  review: "Current limits reloaded. Review your slider values before retrying.", failed: "Update failed. Your changes are retained.",
};
function UpdateNotice({ draft }: { draft: DraftState }) {
  const { error, repeat, retry, reload } = draft;
  if (!error) return null;
    return <div className={styles.notice} role="alert">{ERROR_TEXT[error]}{" "}
      {error === "unknown" && <button type="button" onClick={repeat}>Retry same update</button>}
      {error === "conflict" && <button type="button" onClick={() => void reload()}>Reload limits</button>}
      {(error === "failed" || error === "review") && <button type="button" onClick={retry}>Retry changes</button>}
    </div>;
}
function ReadNotice({ draft }: { draft: DraftState }) {
  const { config, settings } = draft;
  return <>
    {!config && settings.isPending && <span role="status">Loading provider limits…</span>}
    {settings.isError && <span role="alert">Provider limits unavailable.</span>}
    {config && config.provider_limits === undefined && <span role="alert">Provider limits are unavailable on this server.</span>}
  </>;
}
function Limits({ compact, renderProvider, providers = [] }: Props) {
  const membership = useProviderMembership();
  const draft = useLimitDrafts();
  const { config, pending } = draft;
  const { addedProviders } = membership;
  const names = new Set([...providers, ...(config ? providerNames(config, membership) : membership.usageProviders)]);
  return <section className={styles.status} data-compact={compact || undefined} data-dropdown={renderProvider ? "true" : undefined} aria-label={renderProvider ? "Provider agent limits" : "Swarm status"}>
    <ReadNotice draft={draft} />
    <div className={styles.providerGrid} onFocus={compact ? event => event.target.scrollIntoView({ block: "nearest", inline: "nearest" }) : undefined}>
      {[...names].map(provider => <div key={provider} className={styles.row}>{config?.provider_limits && <ProviderSlider provider={provider} config={config} membership={membership} draft={draft} />}{renderProvider?.(provider, !!config?.provider_limits)}</div>)}
    </div>
    {addedProviders?.length === 0 && <span>No providers added. Add a provider in Settings to allow new agents.</span>}
    {pending && <span className={styles.notice} role="status">Updating limits…</span>}
    <UpdateNotice draft={draft} />
  </section>;
}
