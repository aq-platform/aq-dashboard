import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ContractError, isRecord } from "../../api/adapters/contract";
import { ApiError } from "../../api/client";
import { readRetryDelay } from "../../api/retry";

/**
 * The app's shared read-retry policy (owned by the query client defaults), except that a
 * missing item is reported at once. A busy inspection read (for example a retryable
 * `playbook_capacity_exhausted`) is therefore retried with the shared backoff instead of
 * failing the page.
 */
export function retryUnlessMissing(client: QueryClient) {
  const shared = client.getDefaultOptions().queries?.retry;
  return (count: number, error: Error): boolean => {
    if (error instanceof ApiError && error.status === 404) return false;
    if (typeof shared === "function") return shared(count, error);
    if (typeof shared === "number") return count < shared;
    return shared ?? count < 3;
  };
}

/** Whether a read failure is one the user can retry (the case QueryStatus offers "Try again" for). */
export function retryableReadFailure(error: unknown): boolean {
  if (error instanceof ContractError) return false;
  if (error instanceof ApiError) return error.kind !== "contract" && ![401, 403, 404].includes(error.status ?? 0);
  return true;
}

export const CAPACITY_BUSY = "Playbook capacity is busy, retrying automatically…";
export const READ_CAPACITY_BUSY = "Playbook read capacity is busy, retrying automatically…";
export const RUN_CAPACITY_BUSY = "Run capacity is busy, retrying automatically…";
export const CONTROL_CAPACITY_BUSY = "Control capacity is busy, retrying automatically…";

export type PlaybookCapacityReason = "run_capacity" | "read_capacity" | "control_capacity";

export function playbookCapacityReason(error: unknown): PlaybookCapacityReason | "unknown" | null {
  if (!(error instanceof ApiError) || error.status !== 429) return null;
  const body = error.body;
  const isCapacity = error.envelope?.code === "playbook_capacity_exhausted"
    || (isRecord(body) && (body.code === "playbook_capacity_exhausted" || body.error === "playbook_capacity_exhausted"));
  if (!isCapacity) return null;
  const reason = isRecord(body) && typeof body.reason === "string" ? body.reason : undefined;
  if (reason === "run_capacity" || reason === "read_capacity" || reason === "control_capacity") return reason;
  return "unknown";
}

export function isPlaybookCapacityBusy(error: unknown): boolean {
  return playbookCapacityReason(error) !== null;
}

export function capacityBusyMessage(error: unknown): string {
  switch (playbookCapacityReason(error)) {
    case "run_capacity":
      return RUN_CAPACITY_BUSY;
    case "read_capacity":
      return READ_CAPACITY_BUSY;
    case "control_capacity":
      return CONTROL_CAPACITY_BUSY;
    default:
      return CAPACITY_BUSY;
  }
}

/** Keep capacity refusals in a waiting state until they clear or the view unmounts. */
export function usePlaybookReadRetry(missingImmediately = false) {
  const client = useQueryClient();
  const defaults = client.getDefaultOptions().queries;
  const shared = defaults?.retry;
  const retry = (count: number, error: Error) => typeof shared === "function" ? shared(count, error)
    : typeof shared === "number" ? count < shared : shared ?? count < 3;
  return {
    retry: (count: number, error: Error) => isPlaybookCapacityBusy(error) || (missingImmediately ? retryUnlessMissing(client)(count, error) : retry(count, error)),
    retryDelay: (count: number, error: Error) => isPlaybookCapacityBusy(error) ? readRetryDelay(count, error)
      : typeof defaults?.retryDelay === "function" ? defaults.retryDelay(count, error) : defaults?.retryDelay ?? Math.min(1000 * 2 ** count, 30_000),
  };
}

export function capacityBusy(query: { failureReason?: unknown; error: unknown }): boolean {
  return isPlaybookCapacityBusy(query.failureReason ?? query.error);
}
