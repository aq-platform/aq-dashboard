import { adaptConfiguredProviders } from "./configuredProviders";
import seeded from "../../../contracts/live/provider-accounts/fixtures/seeded.json";
import empty from "../../../contracts/live/provider-accounts/fixtures/empty.json";
test("current Server-serialized provider inventory accepts numeric and null revisions", () => {
  expect(adaptConfiguredProviders(seeded)).toEqual(seeded);
  expect(adaptConfiguredProviders(empty)).toEqual(empty);
});
const account = { provider: "openai", account_reference: "team", enabled: true, provisionable: true, credential_profiles: 1 };
const page = () => ({ schema_version: 1, contract: "human-provider-accounts-1", source: "startup_configuration", server_time_ms: 123, revision: 1, accounts: [account] });
test("only bounded sanitized startup account metadata is accepted", () => {
  expect(adaptConfiguredProviders(page()).accounts).toEqual([account]);
  expect(adaptConfiguredProviders({ ...page(), revision: null, accounts: [] }).accounts).toEqual([]);
  for (const raw of [{ ...page(), source: "provider_rpc" }, { ...page(), revision: null }, { ...page(), accounts: [account, account] }, { ...page(), accounts: [{ ...account, enabled: false }] }, { ...page(), secret_file: "private" }, { ...page(), accounts: [{ ...account, authenticated: true }] }, { ...page(), accounts: [{ ...account, credential_profiles: 33 }] }]) expect(() => adaptConfiguredProviders(raw)).toThrow();
});
test("human-provider-accounts-2 per-profile entries are accepted and bounded", () => {
  const profile = { id: "main", credential: "codex-main", enabled: true, needs_reload: true, provisionable: false, revision: "3", version: "7" };
  const v2 = () => ({ contract: "human-provider-accounts-2", schema_version: 2, revision: "12", server_time_ms: 123, source: "server_store", accounts: [{ ...account, profiles: [profile] }] });
  expect(adaptConfiguredProviders(v2()).accounts[0]!.profiles).toEqual([profile]);
  for (const raw of [{ ...v2(), schema_version: 1 }, { ...v2(), accounts: [{ ...account, profiles: [{ ...profile, secret: "x" }] }] }, { ...v2(), accounts: [{ ...account, profiles: [profile, profile] }] }, { ...v2(), accounts: [{ ...account, profiles: [{ ...profile, needs_reload: "yes" }] }] }]) expect(() => adaptConfiguredProviders(raw)).toThrow();
});

test("startup inventory accepts numeric revisions and an absent configuration", () => {
  const v2 = { ...page(), contract: "human-provider-accounts-2", schema_version: 2, accounts: [] };
  expect(adaptConfiguredProviders({ ...v2, revision: null }).accounts).toEqual([]);
  expect(adaptConfiguredProviders({ ...v2, revision: 12 }).revision).toBe(12);
  for (const revision of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, {}]) {
    expect(() => adaptConfiguredProviders({ ...v2, revision })).toThrow();
  }
});
