import { accountAlias, providerLabel } from "../providerLabels";
import { ContractError, isRecord } from "./contract";
type Revision = number | string;
type Rejection = { reason: "invalid_grant" | "refresh_token_reused"; since_ms: number };
/** One credential profile of an account (contract human-provider-accounts-2). `credential` is a reference, never secret material. */
export type CredentialProfile = { id: string; credential: string; enabled: boolean; needs_reload: boolean; provisionable: boolean; revision: Revision; rejection?: Rejection; version: string };
/** `profiles` is present only for human-provider-accounts-2; the older contract reports the count alone. */
export type ConfiguredAccount = { provider: string; account_reference: string; enabled: boolean; provisionable: boolean; credential_profiles: number; profiles?: CredentialProfile[]; login_state?: Rejection & { state: "needs_reload" } };
export type ConfiguredProviders =
  | { schema_version: 1; contract: "human-provider-accounts-1"; source: "startup_configuration"; server_time_ms: number; revision: number | null; accounts: ConfiguredAccount[] }
  | { schema_version: 2; contract: "human-provider-accounts-2"; source: string; server_time_ms: number; revision: Revision | null; accounts: ConfiguredAccount[] };
function ensure(value: unknown): asserts value { if (!value) throw new ContractError("Invalid configured provider accounts"); }
function shape(value: unknown, fields: string): asserts value is Record<string, unknown> { ensure(isRecord(value)); const names = fields.split(" "); ensure(Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name))); }
function integer(value: unknown, maximum = Number.MAX_SAFE_INTEGER): value is number { return Number.isSafeInteger(value) && typeof value === "number" && value > 0 && value <= maximum; }
function label(value: unknown): value is string { return typeof value === "string" && !!value.trim() && value.length <= 512 && !/[\p{Cc}\p{Cs}]/u.test(value); }
function unsigned(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function revision(value: unknown): value is Revision { return unsigned(value) || label(value); }
function validateRejection(value: unknown, account: boolean): void {
  shape(value, account ? "state reason since_ms" : "reason since_ms");
  ensure(!account || value.state === "needs_reload");
  ensure(value.reason === "invalid_grant" || value.reason === "refresh_token_reused");
  ensure(unsigned(value.since_ms));
}
function validateAccount(account: unknown): asserts account is ConfiguredAccount {
  shape(account, "provider account_reference enabled provisionable credential_profiles");
  ensure(label(account.provider) && label(account.account_reference));
  ensure(typeof account.enabled === "boolean" && typeof account.provisionable === "boolean");
  ensure(!account.provisionable || account.enabled);
  ensure(integer(account.credential_profiles, 32));
}

function validateProfile(profile: unknown): asserts profile is CredentialProfile {
  ensure(isRecord(profile));
  const hasRejection = Object.hasOwn(profile, "rejection");
  shape(profile, "id credential enabled needs_reload provisionable revision version" + (hasRejection ? " rejection" : ""));
  if (hasRejection) validateRejection(profile.rejection, false);
  ensure(label(profile.id) && label(profile.credential) && revision(profile.revision) && label(profile.version));
  ensure(typeof profile.enabled === "boolean" && typeof profile.needs_reload === "boolean" && typeof profile.provisionable === "boolean");
}

function validateAccountV2(account: unknown): asserts account is ConfiguredAccount & { profiles: CredentialProfile[] } {
  ensure(isRecord(account));
  const hasLoginState = Object.hasOwn(account, "login_state");
  shape(account, "provider account_reference enabled provisionable credential_profiles profiles" + (hasLoginState ? " login_state" : ""));
  if (hasLoginState) validateRejection(account.login_state, true);
  ensure(label(account.provider) && label(account.account_reference));
  ensure(typeof account.enabled === "boolean" && typeof account.provisionable === "boolean");
  ensure(Number.isSafeInteger(account.credential_profiles) && (account.credential_profiles as number) >= 0 && (account.credential_profiles as number) <= 32);
  ensure(Array.isArray(account.profiles) && account.profiles.length <= 32);
  const ids = new Set<string>();
  for (const profile of account.profiles) { validateProfile(profile); ensure(!ids.has(profile.id)); ids.add(profile.id); }
}

function validateAccounts(accounts: unknown[], version: 1 | 2): void {
  let profiles = 0;
  const seen = new Set<string>();
  for (const account of accounts) {
    if (version === 1) validateAccount(account); else validateAccountV2(account);
    const key = JSON.stringify([account.provider, account.account_reference]);
    ensure(!seen.has(key));
    seen.add(key);
    profiles += Math.max(account.credential_profiles, account.profiles?.length ?? 0);
  }
  ensure(profiles <= 32);
}

/** human-provider-accounts-3 adds sign-in state, which no view reads yet: it is checked and dropped, leaving the -2 page. */
function withoutSignIn(raw: unknown): unknown {
  if (!isRecord(raw) || raw.schema_version !== 3 || raw.contract !== "human-provider-accounts-3") return raw;
  const { sign_in_fresh_for_ms: fresh, accounts, ...page } = raw;
  ensure((fresh === undefined || fresh === null || unsigned(fresh)) && Array.isArray(accounts));
  const strip = (entry: unknown): Record<string, unknown> => {
    ensure(isRecord(entry));
    const { sign_in: signIn, ...rest } = entry;
    ensure(signIn === undefined || (isRecord(signIn) && label(signIn.state)));
    return rest;
  };
  return { ...page, schema_version: 2, contract: "human-provider-accounts-2", accounts: accounts.map(account => {
    const rest = strip(account);
    return Array.isArray(rest.profiles) ? { ...rest, profiles: rest.profiles.map(strip) } : rest;
  }) };
}

/** Accepts human-provider-accounts-3 and -2 (per-profile entries) and the older count-only human-provider-accounts-1. */
export function adaptConfiguredProviders(input: unknown): ConfiguredProviders {
  const raw = withoutSignIn(input);
  shape(raw, "schema_version contract source server_time_ms revision accounts");
  ensure(integer(raw.server_time_ms));
  ensure(Array.isArray(raw.accounts) && raw.accounts.length <= 32);
  if (raw.schema_version === 2 && raw.contract === "human-provider-accounts-2") {
    ensure(label(raw.source) && (raw.revision === null || revision(raw.revision)));
    validateAccounts(raw.accounts, 2);
    return raw as ConfiguredProviders;
  }
  ensure(raw.schema_version === 1 && raw.contract === "human-provider-accounts-1" && raw.source === "startup_configuration");
  ensure(raw.revision === null || integer(raw.revision));
  validateAccounts(raw.accounts, 1);
  ensure(raw.revision !== null || raw.accounts.length === 0);
  return raw as ConfiguredProviders;
}
export function configuredProviderLabel(account: ConfiguredAccount): string {
  return providerLabel(account.provider);
}
export function configuredAccountLabel(account: ConfiguredAccount): string {
  const provider = configuredProviderLabel(account);
  if (accountAlias(account.provider, account.account_reference) || account.account_reference === provider) return provider;
  return `${provider} · ${account.account_reference}`;
}

export function profileLabel(account: ConfiguredAccount, profile: CredentialProfile) {
  // Avoid ambiguous Reload controls if an account has multiple profiles.
  if (account.profiles?.length === 1 && profile.id.startsWith("aq.provider-record/")) {
    return accountAlias(account.provider, account.account_reference)?.profile ?? profile.id;
  }
  return profile.id;
}
export function configuredAccountStatus(account: ConfiguredAccount): string {
  return !account.enabled ? "Disabled" : account.provisionable ? "Enabled · server credentials present" : "Enabled · server credentials unavailable";
}
