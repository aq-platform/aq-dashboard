import { adaptProviderMachines, adaptProviderRecords, cliProgressLabel, recordSignIn, type ProviderRecord } from "./providerRecords";
import { ContractError } from "./adapters/contract";
const node = "00000000-0000-4000-8000-000000000001";
export const record: ProviderRecord = { record_id: "00000000-0000-4000-8000-000000000002", sequence: 1, enabled: true, provider: "google", credential_kind: "antigravity_oauth_token", account_reference: "Team", endpoint_reference: "default", machines: [node], has_source_file: false, local_endpoints: [], harnesses: ["antigravity"] };
test("record lists retain multiple accounts and disabled records; malformed scopes fail", () => {
  expect(adaptProviderRecords({ records: [record, { ...record, record_id: node, enabled: false, account_reference: "Other" }] })).toHaveLength(2);
  for (const machines of [[], ["desktop"], [node, node], null]) expect(() => adaptProviderRecords({ records: [{ ...record, machines }] })).toThrow(ContractError);
  expect(() => adaptProviderRecords({ records: [record, record] })).toThrow(ContractError);
});
test("sign-in never treats absence of a refusal or provisionability as validated login", () => {
  expect(recordSignIn(record)).toBe("Sign-in unverified");
  expect(recordSignIn(record, [{ provider: "google", account_reference: "Team", enabled: true, provisionable: true, credential_profiles: 1 }])).toBe("Sign-in unverified");
  expect(recordSignIn(record, [{ provider: "google", account_reference: "Other", enabled: true, provisionable: false, credential_profiles: 1, login_state: { state: "needs_reload", reason: "invalid_grant", since_ms: 1 } }])).toBe("Sign-in unverified");
  expect(recordSignIn(record, [{ provider: "google", account_reference: "Team", enabled: true, provisionable: false, credential_profiles: 1, login_state: { state: "needs_reload", reason: "invalid_grant", since_ms: 1 } }])).toBe("Needs import");
  expect(recordSignIn({ ...record, credential_kind: "none" })).toBe("Not needed");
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
