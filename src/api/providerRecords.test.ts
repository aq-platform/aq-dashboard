import { adaptProviderMachines, adaptProviderRecords, cliProgressLabel, recordSignIn, type ProviderRecord } from "./providerRecords";
import { ContractError } from "./adapters/contract";
const node = "00000000-0000-4000-8000-000000000001";
export const record: ProviderRecord = { record_id: "00000000-0000-4000-8000-000000000002", sequence: 1, enabled: true, provider: "google", credential_kind: "antigravity_oauth_token", account_reference: "Team", endpoint_reference: "default", machines: [node], has_source_file: false, local_endpoints: [], harnesses: ["antigravity"] };
test("record lists retain multiple accounts and disabled records; malformed scopes fail", () => {
  expect(adaptProviderRecords({ records: [record, { ...record, record_id: node, enabled: false, account_reference: "Other" }] })).toHaveLength(2);
  for (const machines of [[], ["desktop"], [node, node], null]) expect(() => adaptProviderRecords({ records: [{ ...record, machines }] })).toThrow(ContractError);
  expect(() => adaptProviderRecords({ records: [record, record] })).toThrow(ContractError);
});
const at = 1_000_000;
const fresh = 1800000;
const accepted = { state: "verified", reason: null, evidence_at_ms: at, fresh_until_ms: at + fresh };
const refused = { state: "needs_reload", reason: "invalid_grant", evidence_at_ms: at, fresh_until_ms: null };
function projection(sign_in: unknown, extra = {}) {
  return { sign_in_contract: "provider-sign-in-1", sign_in_fresh_for_ms: fresh, server_time_ms: at, records: [{ ...record, sign_in }], ...extra };
}
test("only current per-record acceptance establishes verified sign-in and expires at its bound", () => {
  const [r] = adaptProviderRecords(projection(accepted), 10);
  expect(recordSignIn(r!, 10)).toBe("Sign-in verified");
  expect(recordSignIn(r!, 10 + fresh - 1)).toBe("Sign-in verified");
  expect(recordSignIn(r!, 10 + fresh)).toBe("Sign-in unverified");
  expect(recordSignIn(r!, 10, false)).toBe("Sign-in unverified");
  expect(recordSignIn(record)).toBe("Sign-in unverified");
  expect(recordSignIn({ ...record, credential_kind: "none" })).toBe("Not needed");
});
test("refusals persist until replaced, without leaking evidence across records or accounts", () => {
  for (const reason of ["invalid_grant", "refresh_token_reused"]) {
    const raw = projection({ ...refused, reason });
    raw.records.push({ ...record, record_id: node, sign_in: accepted });
    const records = adaptProviderRecords(raw, 10);
    expect(recordSignIn(records[0]!, 10 + fresh * 2)).toBe("Needs import");
    expect(recordSignIn(records[1]!, 10)).toBe("Sign-in verified");
  }
});
test("absent, stale, future, malformed and unsupported evidence stays unverified", () => {
  for (const evidence of [undefined, null, {}, { state: "unverified" },
    ...["no_login", "no_live_probe", "not_validated", "not_a_login", "evidence_stale"].map(reason => ({ ...accepted, state: "unknown", reason })),
    { ...accepted, reason: "invalid_grant" }, { ...accepted, evidence_at_ms: at + 1 },
    { ...accepted, evidence_at_ms: -1 }, { ...accepted, fresh_until_ms: at },
    { ...accepted, fresh_until_ms: at + fresh + 1 }, { ...accepted, fresh_until_ms: "later" },
    { ...refused, reason: "unrecognized" }, { ...refused, evidence_at_ms: null }, { ...refused, fresh_until_ms: at + fresh }]) {
    expect(recordSignIn(adaptProviderRecords(projection(evidence), 10)[0]!, 10)).toBe("Sign-in unverified");
  }
  for (const envelope of [{ server_time_ms: at + fresh }, { server_time_ms: undefined }, { server_time_ms: -1 },
    { sign_in_contract: undefined }, { sign_in_contract: "future" }, { sign_in_fresh_for_ms: undefined }]) {
    expect(recordSignIn(adaptProviderRecords(projection(accepted, envelope), 10)[0]!, 10)).toBe("Sign-in unverified");
  }
});
test("only public metadata survives adaptation, including nested evidence and endpoints", () => {
  const marker = ["private", "material"].join("-");
  const raw = projection({ ...accepted, login: marker });
  Object.assign(raw.records[0]!, { login: marker, source_file: marker, credential_profile: { secret: marker } });
  raw.records[0]!.local_endpoints.push(Object.assign({ machine: node, host: "localhost", port: 11434 }, { login: marker }));
  const records = adaptProviderRecords(raw, 10);
  expect(JSON.stringify(records)).not.toContain(marker);
  expect(recordSignIn(records[0]!, 10)).toBe("Sign-in verified");
});
test("CLI phases and stale evidence never invent transfer or percent progress", () => {
  const p = { cli: "antigravity", version: "1", state: "pending" as const, phase: "awaiting_report", fresh: false, updated_at: "2026-12-23T12:00:00Z" };
  const machines = adaptProviderMachines({ machines: [{ id: "desktop", label: "Desktop", nodes: [{ node: { id: node }, name: "Worker" }], cli_fetch_progress: [p] }] });
  expect(machines[0]?.nodes[0]?.id).toBe(node);
  expect(cliProgressLabel(p)).toBe("Pending · awaiting report · stale / unconfirmed");
  expect(cliProgressLabel({ ...p, state: "failed", phase: "waiting", last_error: "Catalog mismatch" })).toContain("Catalog mismatch");
  expect(adaptProviderMachines({ machines: [{ id: "desktop", label: "Desktop", nodes: [] }] })[0]?.progress).toEqual([]);
  expect(() => adaptProviderMachines({ machines: [{ id: "desktop", label: "Desktop", nodes: [], cli_fetch_progress: [{ ...p, fresh: "yes" }] }] })).toThrow(ContractError);
});
