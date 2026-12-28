import { http, HttpResponse } from "msw";
import type { AddProviderRecord, ProviderRecord } from "../api/providerRecords";
import { SWARM_MOCKUP, swarmEnvelope } from "./swarm";

/** Explicit fixture scenario for repeatable layout evidence; no login bytes. */
export function providerRecordsHandlers() {
  const node = SWARM_MOCKUP.machines[0]!.nodes[0]!.node.id;
  const initial: ProviderRecord = { record_id: "00000000-0000-4000-8000-000000000021", sequence: 1, enabled: true, provider: "google", credential_kind: "antigravity_oauth_token", account_reference: "Fixture Google account", endpoint_reference: "default", machines: [node], has_source_file: false, local_endpoints: [], harnesses: ["antigravity"] };
  let records: ProviderRecord[] = [
    { ...initial, record_id: "00000000-0000-4000-8000-000000000022", provider: "anthropic", credential_kind: "claude_oauth_token", account_reference: "Fixture Claude account", machines: "all", harnesses: ["claude"] },
    { ...initial, record_id: "00000000-0000-4000-8000-000000000025", provider: "openai", credential_kind: "codex_chatgpt_auth", account_reference: "Fixture Codex account", machines: "all", harnesses: ["codex"] },
    initial,
    { ...initial, record_id: "00000000-0000-4000-8000-000000000023", provider: "ollama", credential_kind: "none", account_reference: "Fixture local endpoint", harnesses: ["opencode"], local_endpoints: [{ machine: node, host: "localhost", port: 11434 }] },
    { ...initial, record_id: "00000000-0000-4000-8000-000000000024", enabled: false, account_reference: "Fixture removed account" },
  ];
  const receipts = new Map<string, ProviderRecord | { record_id: string; provider: string | undefined; enabled: boolean }>();
  return [
    http.get("/api/human/provider-accounts", () => HttpResponse.json({ schema_version: 2, contract: "human-provider-accounts-2", source: "provider_records", server_time_ms: Date.now(), revision: 1, accounts: [] })),
    http.get("/api/provider-records", () => {
      const now = Date.now();
      return HttpResponse.json({ sign_in_contract: "provider-sign-in-1", server_time_ms: now, sign_in_fresh_for_ms: 1800000,
        records: records.map(r => ({ ...r, sign_in: r.provider === "anthropic"
          ? { state: "verified", reason: null, evidence_at_ms: now, fresh_until_ms: now + 1800000 }
          : r.provider === "openai"
            ? { state: "needs_reload", reason: "invalid_grant", evidence_at_ms: now, fresh_until_ms: null }
            : { state: "unknown", reason: r.credential_kind === "none" ? "not_a_login" : "no_login", evidence_at_ms: null, fresh_until_ms: null } })) });
    }),
    http.post("/api/provider-records", async ({ request }) => {
      const body = await request.json() as AddProviderRecord;
      if (receipts.has(body.operation_id)) return HttpResponse.json(receipts.get(body.operation_id));
      const record: ProviderRecord = { ...body, record_id: crypto.randomUUID(), sequence: records.length + 1, enabled: true, has_source_file: false, harnesses: [body.credential_kind === "none" ? "opencode" : body.provider === "google" ? "antigravity" : body.provider === "anthropic" ? "claude" : "codex"] };
      records = [...records, record]; receipts.set(body.operation_id, record); return HttpResponse.json(record);
    }),
    http.post("/api/provider-records/remove", async ({ request }) => {
      const body = await request.json() as { operation_id: string; record_id: string };
      if (receipts.has(body.operation_id)) return HttpResponse.json(receipts.get(body.operation_id));
      records = records.map(r => r.record_id === body.record_id ? { ...r, enabled: false } : r);
      const response = { record_id: body.record_id, provider: records.find(r => r.record_id === body.record_id)?.provider, enabled: false };
      receipts.set(body.operation_id, response); return HttpResponse.json(response);
    }),
    http.get("/api/v1/swarm", () => {
      const now = new Date().toISOString();
      return HttpResponse.json(swarmEnvelope({ ...SWARM_MOCKUP, machines: SWARM_MOCKUP.machines.map((m, i) => ({ ...m, cli_fetch_progress: i === 0 ? [
        { cli: "claude", version: "2.0", state: "installed", phase: "installed", updated_at: now, fresh: true },
        { cli: "antigravity", version: "1.0", state: "pending", phase: "awaiting_report", updated_at: now, fresh: false },
        { cli: "opencode", version: "1.0", state: "failed", phase: "waiting", updated_at: now, fresh: true, last_error: "Fixture: catalog versions disagree" },
      ] : [] })) }, now));
    }),
  ];
}
