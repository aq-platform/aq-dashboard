import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { ApiError, isHttpClientError, isProtectedReadFailure } from "../../api/client";
import { adaptProviderMachines, applyRecordChange, cliProgressLabel, readProviderRecords, recordSignIn, type AddProviderRecord, type ProviderRecord, type RecordChange } from "../../api/providerRecords";
import { pollUnlessSettled } from "../../api/retry";
import { queryKey } from "../../api/queryKeys";
import { useSession } from "../../app/session";
import { useRead } from "../../app/useRead";
import { PANEL_READ } from "../../app/sessionAccess";
import { ActionButton, Panel } from "../../components/layout/Workspace";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { RetainedNotice } from "../../components/QueryStatus/RetainedNotice";
import { useIntelligenceDraft } from "./IntelligenceDrafts";
import styles from "./ProviderRecords.module.css";

const OPTIONS = [
  { name: "Anthropic", provider: "anthropic", kind: "claude_oauth_token" },
  { name: "OpenAI (Codex)", provider: "openai", kind: "codex_chatgpt_auth" },
  { name: "OpenAI (OpenCode)", provider: "openai", kind: "opencode_chatgpt_auth" },
  { name: "Google", provider: "google", kind: "antigravity_oauth_token" },
  { name: "Ollama", provider: "ollama", kind: "none" },
];
const providerName = (id: string) => ({ anthropic: "Anthropic", openai: "OpenAI", google: "Google", ollama: "Ollama" })[id] ?? id;
export function ProviderRecords() {
  const { queryContext } = useSession();
  const client = useQueryClient();
  const key = queryKey(queryContext, "provider-records", {});
  const records = useQuery({ queryKey: key, queryFn: ({ signal }) => readProviderRecords(signal), retry: false, refetchInterval: pollUnlessSettled(5000), meta: PANEL_READ });
  const machines = useRead({ resource: "provider-record-machines", path: "/api/v1/swarm", adapt: adaptProviderMachines, pollMs: 2000, meta: PANEL_READ });
  const [evidenceTime, setEvidenceTime] = useState(() => performance.now());
  useEffect(() => {
    const now = performance.now();
    const expiry = Math.min(...(records.data ?? []).flatMap(r => r.sign_in?.expires_at !== undefined && r.sign_in.expires_at > evidenceTime ? [r.sign_in.expires_at] : []));
    if (!Number.isFinite(expiry)) return;
    const timer = window.setTimeout(() => setEvidenceTime(performance.now()), Math.max(0, Math.ceil(expiry - now)));
    return () => window.clearTimeout(timer);
  }, [records.data, evidenceTime]);
  const [queue, setQueue] = useState<RecordChange[]>([]);
  const [adding, setAdding] = useState(false);
  const [option, setOption] = useState("0");
  const [account, setAccount] = useState("");
  const [endpoint, setEndpoint] = useState("default");
  const [all, setAll] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [addresses, setAddresses] = useState<Record<string, { host: string; port: string }>>({});
  const [pending, setPending] = useState(false);
  const [unknown, setUnknown] = useState<RecordChange | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (adding) form.current?.querySelector("select")?.focus(); }, [adding]);
  const choice = OPTIONS[Number(option)]!;
  const local = choice.kind === "none";
  const machineData = !machines.isError ? machines.data?.view : undefined;
  const nodes = machineData?.flatMap(m => m.nodes.map(n => ({ ...n, label: `${m.label} · ${n.name}` }))) ?? [];
  const dirty = adding || queue.length > 0;
  async function persist(change: RecordChange) {
    setPending(true); setError(null);
    try {
      await applyRecordChange(change);
      setQueue(old => old.filter(c => c.request.operation_id !== change.request.operation_id));
      setUnknown(null);
      if (change.kind === "add") setAdded(true);
      await client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({ predicate: q => q.queryKey.includes("configured-provider-accounts") || q.queryKey.includes("provider-settings") });
      return true;
    } catch (e) {
      if (isHttpClientError(e)) { setUnknown(null); setError(e.serverMessage ?? "Provider change refused. Your edits are preserved."); }
      else { setUnknown(change); setError("Provider change is unconfirmed. Retry the same operation before making more edits."); }
      return false;
    } finally { setPending(false); }
  }
  const drafts = useIntelligenceDraft({ id: "provider-records", label: "providers", dirty, locked: adding || pending || unknown !== null, order: 200,
    save: async () => { for (const change of queue) if (!await persist(change)) return false; return true; } });
  const locked = pending || drafts.saving || unknown !== null;
  function resetForm() { setAdding(false); setAccount(""); setEndpoint("default"); setSelected([]); setAddresses({}); setError(null); }
  function stage() {
    if (!form.current?.reportValidity()) return;
    if ((!all || local) && selected.length === 0) { setError("Choose at least one machine."); return; }
    const request: AddProviderRecord = { operation_id: crypto.randomUUID(), provider: choice.provider, credential_kind: choice.kind,
      account_reference: account.trim(), endpoint_reference: endpoint.trim(), machines: all && !local ? "all" : selected,
      local_endpoints: local ? selected.map(machine => ({ machine, host: addresses[machine]?.host.trim() || "localhost", port: Number(addresses[machine]?.port ?? "11434") })) : [] };
    setQueue(old => [...old, { kind: "add", request }]); resetForm(); drafts.dismissMessage();
  }
  const unavailable = records.error instanceof ApiError && records.error.status === 404;
  const usable = records.data && !(records.isError && isProtectedReadFailure(records.error));
  function scopeNames(record: Pick<ProviderRecord, "machines">) {
    return record.machines === "all" ? "All" : record.machines.map(id => nodes.find(n => n.id === id)?.label ?? `Unreported machine (${id})`).join(", ");
  }
  return <Panel title="Providers" description="Add provider accounts and choose where they can run. Save applies your staged changes. Running agents can finish after removal."
    actions={<ActionButton disabled={locked || adding || !usable || records.isError} onClick={() => { setAdding(true); setError(null); }}>Add provider</ActionButton>}>
    {!usable ? unavailable ? <p>Provider records are unavailable on this server.</p> : <QueryStatus status={records.isError ? "error" : "pending"} error={records.error} label="provider records" onRetry={() => void records.refetch()} /> : <div className={styles.content}>
      <RetainedNotice query={records} />
      {machines.isError && <p role="status">Machine and CLI state unavailable. Saved machine scopes remain visible.</p>}
      {records.isError && <p role="status">Live sign-in evidence unavailable.</p>}
      <p className={styles.meta}>Choose machine restrictions when adding a provider. Existing restrictions cannot be edited on this server.</p>
      <table className={styles.table} aria-label="Provider records">
        <thead><tr><th scope="col">Provider</th><th scope="col">Sign-in</th><th scope="col">Machines</th><th scope="col">CLI on machines</th><th scope="col">Actions</th></tr></thead>
        <tbody>{records.data!.map(record => {
          const removal = queue.find(c => c.kind === "remove" && c.request.record_id === record.record_id);
          const admitted = machineData?.filter(m => m.nodes.some(n => (record.machines === "all" || record.machines.includes(n.id)) && (record.credential_kind !== "none" || record.local_endpoints.some(e => e.machine === n.id))));
          return <tr key={record.record_id}>
            <td data-label="Provider"><strong>{providerName(record.provider)}</strong><p>{record.enabled ? removal ? "Removal pending" : "Enabled" : "Removed"}</p><details><summary>Account details</summary><p>{record.account_reference} · {record.endpoint_reference}</p><p>{record.credential_kind}</p>{record.local_endpoints.map(e => <p key={e.machine}>{nodes.find(n => n.id === e.machine)?.label ?? e.machine}: {e.host}:{e.port}</p>)}</details></td>
            <td data-label="Sign-in">{recordSignIn(record, Math.max(evidenceTime, performance.now()), !records.isError)}{record.enabled && record.credential_kind !== "none" && <p><code>aq provider login import {record.provider} --file …</code></p>}</td>
            <td data-label="Machines">{scopeNames(record)}</td>
            <td data-label="CLI on machines">{!admitted?.length ? "No machine evidence" : <ul>{admitted.map(m => <li key={m.id}><strong>{m.label}</strong><ul>{record.harnesses.map(h => {
              const progress = m.progress.filter(p => p.cli === h);
              return <li key={h}>{h}: {progress.length ? progress.map((p, i) => <span key={i}>{cliProgressLabel(p)} · {p.version}<br /><time dateTime={p.updated_at}>{new Date(p.updated_at).toLocaleString()}</time></span>) : "Not reported"}</li>;
            })}</ul></li>)}</ul>}</td>
            <td data-label="Actions">{record.enabled && <ActionButton disabled={locked} aria-label={`${removal ? "Undo removal of" : "Remove"} ${providerName(record.provider)} ${record.account_reference}`} onClick={() => {
              setError(null); drafts.dismissMessage();
              setQueue(old => removal ? old.filter(c => c !== removal) : [...old, { kind: "remove", request: { operation_id: crypto.randomUUID(), record_id: record.record_id } }]);
            }}>{removal ? "Undo removal" : "Remove"}</ActionButton>}</td>
          </tr>;
        })}</tbody>
      </table>
      {records.data!.length === 0 && <p>No provider records yet.</p>}
      {queue.filter(c => c.kind === "add").map(c => c.kind === "add" && <div className={styles.staged} key={c.request.operation_id}><p>Addition pending: {providerName(c.request.provider)} · {c.request.account_reference} · {scopeNames(c.request)}</p><ActionButton disabled={locked} onClick={() => setQueue(old => old.filter(q => q !== c))}>Cancel addition of {c.request.account_reference}</ActionButton></div>)}
      {adding && <form ref={form} className={styles.form} onSubmit={e => { e.preventDefault(); stage(); }}>
        <h3>Add provider</h3>
        <label>Provider<select value={option} disabled={locked} onChange={e => setOption(e.target.value)}>{OPTIONS.map((p, i) => <option key={i} value={i}>{p.name}</option>)}</select></label>
        <label>Account reference<input required maxLength={512} value={account} disabled={locked} onChange={e => setAccount(e.target.value)} /></label>
        <label>Endpoint reference<input required maxLength={512} value={endpoint} disabled={locked} onChange={e => setEndpoint(e.target.value)} /></label>
        <fieldset disabled={locked}><legend>Machines</legend>
          {!local && <label className={styles.check}><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />All machines</label>}
          {(!all || local) && <>{nodes.length === 0 && <p>No machines available. Try reloading machine state.</p>}{nodes.map(n => <label className={styles.check} key={n.id}><input type="checkbox" checked={selected.includes(n.id)} onChange={e => setSelected(old => e.target.checked ? [...old, n.id] : old.filter(id => id !== n.id))} />{n.label}</label>)}</>}
        </fieldset>
        {local ? <><p>Use a loopback or link-local host on each chosen machine.</p>{selected.map(id => <fieldset key={id} disabled={locked}><legend>{nodes.find(n => n.id === id)?.label ?? id}</legend>
          <label>Host<input required value={addresses[id]?.host ?? "localhost"} onChange={e => setAddresses(old => ({ ...old, [id]: { host: e.target.value, port: old[id]?.port ?? "11434" } }))} /></label>
          <label>Port<input type="number" required min={1} max={65535} step={1} value={addresses[id]?.port ?? "11434"} onChange={e => setAddresses(old => ({ ...old, [id]: { host: old[id]?.host ?? "localhost", port: e.target.value } }))} /></label>
        </fieldset>)}</> : <div><h4>Sign-in</h4><p>Run this on the machine holding your CLI login after saving the record:</p><code>aq provider login import {choice.provider} --file …</code><p>Replace … with the path to your CLI login file. This page never receives its contents.</p></div>}
        <p>Stage this provider, then use Settings Save.</p><div className={styles.actions}><button type="submit" disabled={locked}>Stage provider</button><ActionButton disabled={locked} onClick={resetForm}>Cancel</ActionButton></div>
      </form>}
      {added && <p role="status">Provider added. <Link to="/settings?tab=intelligence">Add its models in Intelligence</Link>.</p>}
      {error && <p role="alert">{error}</p>}
      {unknown && <ActionButton disabled={pending} onClick={() => void persist(unknown)}>Retry same provider operation</ActionButton>}
      <ActionButton disabled={locked || dirty} onClick={() => { void records.refetch(); void machines.refetch(); }}>Reload providers and state</ActionButton>
    </div>}
  </Panel>;
}
