import { useEffect, useRef, useState } from "react";
import { useSwarmSettings, useUpdateSwarmLimits, type UpdateSwarmLimits, type SwarmSettings } from "../../api/swarmSettings";
import { ApiError, isProtectedReadFailure } from "../../api/client";
import { ContractError } from "../../api/adapters/contract";

type Drafts = Record<string, number | null>;
type LimitError = "unknown" | "conflict" | "failed" | "review";
function latestRevision(config: SwarmSettings, base?: SwarmSettings) {
  return !base || BigInt(config.revision) >= BigInt(base.revision);
}
function limitFailure(cause: unknown): LimitError {
  if (cause instanceof ContractError) return "unknown";
  if (!(cause instanceof ApiError)) return "failed";
  if (cause.effectUnknown || cause.kind === "contract") return "unknown";
  if ((cause.status ?? 0) >= 500) return "unknown";
  return cause.status === 409 ? "conflict" : "failed";
}
function remainingDrafts(drafts: Drafts, { provider, limit }: NonNullable<UpdateSwarmLimits["provider"]>) {
  const remaining = { ...drafts };
  if (remaining[provider] === limit) delete remaining[provider];
  return remaining;
}
export function useLimitDrafts() {
  const settings = useSwarmSettings();
  const mutation = useUpdateSwarmLimits();
  const config = settings.isError && isProtectedReadFailure(settings.error) ? undefined : settings.data;
  const [drafts, setDrafts] = useState<Drafts>({});
  const draftsRef = useRef<Drafts>({});
  const base = useRef<SwarmSettings | undefined>(config);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<LimitError | null>(null);
  const errorRef = useRef<typeof error>(null);
  const uncertain = useRef<UpdateSwarmLimits | null>(null);
  function updateError(value: typeof error) { errorRef.current = value; setError(value); }
  function updateDrafts(value: Drafts) { draftsRef.current = value; setDrafts(value); }
  useEffect(() => {
    if (busy.current || errorRef.current) return;
    if (!Object.keys(draftsRef.current).length && config && latestRevision(config, base.current)) base.current = config;
  }, [config]);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function send(request: UpdateSwarmLimits) {
    busy.current = true; setPending(true); updateError(null);
    try {
      const result = await mutation.mutateAsync(request);
      base.current = result; uncertain.current = null;
      updateDrafts(remainingDrafts(draftsRef.current, request.provider!));
    } catch (cause) {
      const failure = limitFailure(cause);
      if (failure === "unknown") uncertain.current = request;
      updateError(failure);
    } finally {
      busy.current = false; setPending(false);
      if (!errorRef.current && Object.keys(draftsRef.current).length) timer.current = setTimeout(flush, 350);
    }
  }
  function flush() {
    if (busy.current || errorRef.current) return;
    if (!base.current || settings.isError) return;
    const entry = Object.entries(draftsRef.current)[0];
    if (!entry) return;
    void send({ operation_id: crypto.randomUUID(), expected_revision: base.current.revision, provider: { provider: entry[0], limit: entry[1] } });
  }
  function change(provider: string, limit: number | null) {
    updateDrafts({ ...draftsRef.current, [provider]: limit });
    clearTimeout(timer.current); timer.current = setTimeout(flush, 350);
  }
  async function reload() {
    try {
      const result = await settings.refetch();
      if (result.isError || !result.data) throw result.error;
      base.current = result.data; updateError("review");
    } catch { updateError("conflict"); }
  }
  function finishChange() { clearTimeout(timer.current); flush(); }
  function repeat() { if (uncertain.current) void send(uncertain.current); }
  function retry() { updateError(null); flush(); }
  return { config, settings, drafts, pending, error, change, finishChange, repeat, retry, reload };
}

