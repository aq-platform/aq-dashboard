import { apiGet, apiSend, ApiError } from "./client";
import { adaptConfiguredProviders, type ConfiguredProviders } from "./adapters/configuredProviders";
import { isRecord } from "./adapters/contract";

/** The provider accounts read shared by the shell's usage strip, the swarm header and Settings. */
export const CONFIGURED_PROVIDERS_KEY = { contract: "human-provider-accounts-1" } as const;
export async function readConfiguredProviders(signal: AbortSignal, timeoutMs: number): Promise<ConfiguredProviders> {
  return adaptConfiguredProviders(await apiGet<unknown>("/api/human/provider-accounts", AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])));
}

/**
 * provider.credential.reload: re-read one subscription login from its configured source, probe it and store it as
 * the newest version. The server answers status and version only, never the login.
 *
 * No schema for this command is vendored in this repository, so this adapter is the single place that knows its
 * transport (`POST /api/v1/commands/provider.credential.reload`), its command parameters (operation ID, credential reference and registry revision) and its typed outcomes. The outcome may arrive as a success body `status` or as an
 * error `code`; both are mapped to the same typed result here.
 */
export const RELOAD_OUTCOMES = ["reloaded", "unchanged", "needs_reload", "source_missing", "source_unavailable", "source_invalid", "source_not_newer", "unknown_credential", "no_material_store", "probe_failed"] as const;
export type ReloadOutcome = typeof RELOAD_OUTCOMES[number];
export type ReloadRequest = { operation_id: string; credential: string; revision: number };
export type ReloadResult =
  | { kind: "outcome"; outcome: ReloadOutcome; version: string | null }
  /** The request may or may not have taken effect (transport failure, 5xx or an unreadable answer). */
  | { kind: "unknown" }
  /** Refused before taking effect (e.g. not authorized); `status` is the HTTP status. */
  | { kind: "refused"; status: number | null };

export const RELOAD_PATH = "/api/v1/commands/provider.credential.reload";
const isOutcome = (value: unknown): value is ReloadOutcome => typeof value === "string" && (RELOAD_OUTCOMES as readonly string[]).includes(value);
const boundedVersion = (value: unknown) => (typeof value === "string" && value.length <= 64 && /^[\w.:-]+$/.test(value)) ? value : typeof value === "number" && Number.isSafeInteger(value) ? String(value) : null;

/** Unwraps an optional `{ data: … }` envelope and reads the typed status. */
function outcomeOf(raw: unknown): { outcome: ReloadOutcome; version: string | null } | null {
  const body = isRecord(raw) && isRecord(raw.data) ? raw.data : raw;
  if (!isRecord(body)) return null;
  let status = body.status ?? body.outcome ?? body.code ?? body.error;
  if ((status === "conflict" || status === "not_found") && typeof body.message === "string") {
    status = body.message.split(":", 1)[0];
  }
  return isOutcome(status) ? { outcome: status, version: boundedVersion(body.version) } : null;
}

export async function reloadProviderCredential(request: ReloadRequest): Promise<ReloadResult> {
  try {
    const typed = outcomeOf(await apiSend<unknown>("POST", RELOAD_PATH, { params: request }));
    return typed ? { kind: "outcome", ...typed } : { kind: "unknown" };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const typed = outcomeOf(error.envelope) ?? outcomeOf(error.body);
    if (typed) return { kind: "outcome", ...typed };
    const status = error.status ?? null;
    if (error.effectUnknown || error.kind !== "http" || status === null || status >= 500) return { kind: "unknown" };
    return { kind: "refused", status };
  }
}

export function reloadMessage(result: ReloadResult): string {
  if (result.kind === "unknown") return "Reload outcome is unknown. Provider accounts were refreshed; check the profile before reloading again.";
  if (result.kind === "refused") return result.status === 401 || result.status === 403 ? "Reload refused: you are not allowed to reload provider credentials." : `Reload refused by AQ${result.status ? ` (HTTP ${result.status})` : ""}.`;
  switch (result.outcome) {
    case "reloaded": return `Credential reloaded${result.version ? ` (version ${result.version})` : ""}.`;
    case "unchanged": return "The configured login is already current.";
    case "source_unavailable": return "AQ could not read the configured login file. Check that the file exists and is readable only by its owner.";
    case "source_invalid": return "The login file does not match this provider.";
    case "source_not_newer": return "The source file has no newer login to store.";
    case "unknown_credential": return "AQ could not find an enabled credential at this revision. Check the refreshed profile.";
    case "no_material_store": return "AQ has no credential store configured.";
    case "needs_reload": return "The login was read but the provider still rejects it. Sign in again on the source machine, then reload.";
    case "source_missing": return "Reload failed: the configured login source file was not found on the server.";
    case "probe_failed": return "Reload failed: the provider check of the new login did not succeed. The previous login is unchanged.";
  }
}
