import { apiGet, apiSend } from "./client";
import { ContractError, isRecord } from "./adapters/contract";

/** Spec 0022 opt-in; the default build keeps the existing Providers workflow. */
export const provider_records = import.meta.env.VITE_PROVIDER_RECORDS === "true";
/** Only typed public evidence is retained; expires_at uses the monotonic client clock. */
export type RecordSignIn = { state: "verified" | "needs_reload"; evidence_at_ms: number; expires_at?: number };
export type ProviderRecord = {
  record_id: string; sequence: number; enabled: boolean; provider: string; credential_kind: string;
  account_reference: string; endpoint_reference: string; machines: "all" | string[];
  sign_in?: RecordSignIn;
  has_source_file: boolean; local_endpoints: { machine: string; host: string; port: number }[]; harnesses: string[];
};
export type AddProviderRecord = Pick<ProviderRecord, "provider" | "credential_kind" | "account_reference" | "endpoint_reference" | "machines" | "local_endpoints"> & { operation_id: string };
export type RecordChange = { kind: "add"; request: AddProviderRecord } | { kind: "remove"; request: { operation_id: string; record_id: string } };
export type CliProgress = { cli: string; version: string; state: "pending" | "installed" | "failed"; phase: string; updated_at: string; fresh: boolean; last_error?: string | null };
export type ProviderMachine = { id: string; label: string; nodes: { id: string; name: string }[]; progress: CliProgress[] };
const text = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 512;
const uuid = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x) && !/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(x);
function ensure(x: unknown): asserts x { if (!x) throw new ContractError("Invalid provider records response"); }
export function adaptProviderRecord(x: unknown): ProviderRecord {
  ensure(isRecord(x));
  ensure(uuid(x.record_id) && Number.isSafeInteger(x.sequence) && (x.sequence as number) >= 0 && typeof x.enabled === "boolean");
  ensure([x.provider, x.credential_kind, x.account_reference, x.endpoint_reference].every(text));
  ensure(x.machines === "all" || (Array.isArray(x.machines) && x.machines.length > 0 && x.machines.every(uuid) && new Set(x.machines).size === x.machines.length));
  ensure(typeof x.has_source_file === "boolean" && Array.isArray(x.harnesses) && x.harnesses.every(text));
  ensure(Array.isArray(x.local_endpoints) && x.local_endpoints.every(e => isRecord(e) && uuid(e.machine) && text(e.host) && Number.isInteger(e.port) && (e.port as number) > 0 && (e.port as number) <= 65535));
  // Pick the public record fields: never retain unexpected credential material.
  return { record_id: x.record_id, sequence: x.sequence as number, enabled: x.enabled,
    provider: x.provider as string, credential_kind: x.credential_kind as string,
    account_reference: x.account_reference as string, endpoint_reference: x.endpoint_reference as string,
    machines: x.machines as ProviderRecord["machines"], has_source_file: x.has_source_file,
    harnesses: [...x.harnesses] as string[], local_endpoints: x.local_endpoints.map(e => ({ machine: e.machine, host: e.host, port: e.port })) };
}
const timestamp = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
function adaptSignIn(raw: unknown, envelope: Record<string, unknown>, receivedAt: number): RecordSignIn | undefined {
  if (envelope.sign_in_contract !== "provider-sign-in-1" || !timestamp(envelope.server_time_ms)
    || envelope.sign_in_fresh_for_ms !== 1800000 || !isRecord(raw)
    || !timestamp(raw.evidence_at_ms) || raw.evidence_at_ms > envelope.server_time_ms) return;
  if (raw.state === "needs_reload" && ["invalid_grant", "refresh_token_reused"].includes(String(raw.reason)) && raw.fresh_until_ms === null)
    return { state: "needs_reload", evidence_at_ms: raw.evidence_at_ms };
  if (raw.state === "verified" && raw.reason === null && timestamp(raw.fresh_until_ms)
    && raw.fresh_until_ms === raw.evidence_at_ms + envelope.sign_in_fresh_for_ms && raw.fresh_until_ms > envelope.server_time_ms)
    return { state: "verified", evidence_at_ms: raw.evidence_at_ms, expires_at: receivedAt + raw.fresh_until_ms - envelope.server_time_ms };
  // Absent, stale, unknown and unsupported evidence cannot establish sign-in.
}
export function adaptProviderRecords(raw: unknown, receivedAt = performance.now()): ProviderRecord[] {
  ensure(isRecord(raw) && Array.isArray(raw.records));
  const records = raw.records.map(x => ({ ...adaptProviderRecord(x), sign_in: isRecord(x) ? adaptSignIn(x.sign_in, raw, receivedAt) : undefined }));
  ensure(new Set(records.map(r => r.record_id)).size === records.length);
  return records;
}
export async function readProviderRecords(signal?: AbortSignal) {
  // Start before the request so network latency can only shorten freshness.
  const startedAt = performance.now();
  return adaptProviderRecords(await apiGet("/api/provider-records", signal), startedAt);
}
/** Replaying an identical operation is the published reconciliation mechanism. */
export async function applyRecordChange(change: RecordChange): Promise<void> {
  if (change.kind === "add") {
    const record = adaptProviderRecord(await apiSend("POST", "/api/provider-records", change.request));
    ensure(record.enabled && record.provider === change.request.provider && record.account_reference === change.request.account_reference && record.endpoint_reference === change.request.endpoint_reference);
  } else {
    const raw = await apiSend<unknown>("POST", "/api/provider-records/remove", change.request);
    ensure(isRecord(raw) && raw.record_id === change.request.record_id && raw.enabled === false);
  }
}
/** PR #1015: machine ids are service keys; record scopes are node UUIDs. Keep both. */
export function adaptProviderMachines(raw: unknown): ProviderMachine[] {
  ensure(isRecord(raw) && Array.isArray(raw.machines));
  return raw.machines.map(m => {
    ensure(isRecord(m) && text(m.id) && text(m.label) && Array.isArray(m.nodes));
    const nodes = m.nodes.map(n => { ensure(isRecord(n) && isRecord(n.node) && uuid(n.node.id) && text(n.name)); return { id: n.node.id, name: n.name }; });
    ensure(m.cli_fetch_progress === undefined || Array.isArray(m.cli_fetch_progress));
    const progress = (m.cli_fetch_progress ?? []) as unknown[];
    for (const p of progress) {
      ensure(isRecord(p) && text(p.cli) && text(p.version) && ["pending", "installed", "failed"].includes(String(p.state)) && text(p.phase));
      ensure(typeof p.fresh === "boolean" && typeof p.updated_at === "string" && Number.isFinite(Date.parse(p.updated_at)) && (p.last_error == null || typeof p.last_error === "string"));
    }
    return { id: m.id, label: m.label, nodes, progress: progress as CliProgress[] };
  });
}
export function recordSignIn(record: ProviderRecord, now = performance.now(), available = true): string {
  if (record.credential_kind === "none") return "Not needed";
  if (!available) return "Sign-in unverified";
  if (record.sign_in?.state === "needs_reload") return "Needs import";
  if (record.sign_in?.state === "verified" && record.sign_in.expires_at !== undefined && record.sign_in.expires_at > now) return "Sign-in verified";
  return "Sign-in unverified";
}
export function cliProgressLabel(p: CliProgress): string {
  const state = p.state === "installed" ? "Installed" : p.state === "failed" ? "Failed" : "Pending";
  return `${state} · ${p.phase.replaceAll("_", " ")}${p.fresh ? "" : " · stale / unconfirmed"}${p.last_error ? ` · ${p.last_error}` : ""}`;
}
