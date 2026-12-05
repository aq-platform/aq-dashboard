import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { configuredAccountLabel, configuredAccountStatus, type ConfiguredAccount, type CredentialProfile } from "../../api/adapters/configuredProviders";
import { CONFIGURED_PROVIDERS_KEY, readConfiguredProviders, reloadMessage, reloadProviderCredential, type ReloadResult } from "../../api/providerCredentials";
import { queryKey } from "../../api/queryKeys";
import { useSession } from "../../app/session";
import { ActionButton, Panel } from "../../components/layout/Workspace";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import styles from "./Providers.module.css";

const accountKey = (account: ConfiguredAccount) => JSON.stringify([account.provider, account.account_reference]);

/** Provider accounts with their credential profiles and a per-profile Reload (provider.credential.reload). */
export function ProviderAccounts() {
  const { bootstrap, queryContext } = useSession();
  const capability = bootstrap.capability("providers.configured.read");
  const client = useQueryClient();
  const key = queryKey(queryContext, "configured-provider-accounts", CONFIGURED_PROVIDERS_KEY);
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => readConfiguredProviders(signal, 15_000), enabled: capability.enabled, retry: false });
  const [pending, setPending] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, ReloadResult>>({});
  async function reload(account: ConfiguredAccount, profile: CredentialProfile, revision: number) {
    const id = JSON.stringify([account.provider, account.account_reference, profile.id]);
    setPending(id); setResults(old => { const next = { ...old }; delete next[id]; return next; });
    let result: ReloadResult;
    try { result = await reloadProviderCredential({ operation_id: crypto.randomUUID(), credential: profile.credential, revision }); }
    catch { result = { kind: "unknown" }; }
    setResults(old => ({ ...old, [id]: result }));
    setPending(null);
    void client.invalidateQueries({ predicate: q => q.queryKey.includes("configured-provider-accounts") });
  }
  return <Panel title="Provider accounts" description="Credential profiles configured on the server. Reload re-reads a login from its configured source file and checks it with the provider; the login itself is never shown.">
    {!capability.enabled ? <p className={styles.meta}>Provider accounts unavailable: {capability.reason}</p>
      : !query.data ? <QueryStatus status={query.isError ? "error" : "pending"} error={query.error} label="provider accounts" onRetry={() => void query.refetch()} />
      : query.data.accounts.length === 0 ? <p className={styles.meta}>No provider accounts configured.</p>
      : <ul className={styles.list} aria-label="Provider accounts">
        {query.data.accounts.map(account => <li key={accountKey(account)} className={styles.account}>
          <div><strong>{configuredAccountLabel(account)}</strong><p className={styles.meta}>{configuredAccountStatus(account)}</p></div>
          {account.profiles === undefined
            ? <p className={styles.meta}>{account.credential_profiles} credential {account.credential_profiles === 1 ? "profile" : "profiles"}</p>
            : account.profiles.length === 0 ? <p className={styles.meta}>No credential profiles</p>
            : <ul className={styles.list} aria-label={`${configuredAccountLabel(account)} credential profiles`}>
              {account.profiles.map(profile => {
                const id = JSON.stringify([account.provider, account.account_reference, profile.id]);
                const revision = typeof profile.revision === "string" && !/^\d+$/.test(profile.revision) ? NaN : Number(profile.revision);
                const canReload = Number.isSafeInteger(revision) && revision > 0;
                const result = results[id]; const busy = pending === id;
                const ok = result?.kind === "outcome" && (result.outcome === "reloaded" || result.outcome === "unchanged");
                return <li key={profile.id} className={styles.row}>
                  <div><strong>{profile.id}</strong><p className={styles.meta}>Credential {profile.credential} · version {profile.version}</p></div>
                  <div className={styles.state}>{profile.enabled ? (profile.provisionable ? "Available" : "Unavailable") : "Disabled"}
                    {profile.needs_reload && <p><span className={styles.badge}>Needs reload</span></p>}
                    {busy && <p role="status" className={styles.meta}>Reloading…</p>}
                    {result && !busy && <p role={ok ? "status" : "alert"} className={ok ? styles.meta : styles.error}>{reloadMessage(result)}</p>}
                  </div>
                  <ActionButton disabled={pending !== null || !canReload} aria-label={`Reload ${profile.id} for ${configuredAccountLabel(account)}`} onClick={() => void reload(account, profile, revision)}>{busy ? "Reloading…" : "Reload"}</ActionButton>
                </li>;
              })}
            </ul>}
        </li>)}
      </ul>}
  </Panel>;
}
