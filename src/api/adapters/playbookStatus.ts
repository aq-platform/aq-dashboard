import { ContractError, isRecord } from "./contract";

export type DriverCapacityState = {
  lastQuantumExhausted: boolean;
  exhaustedQuanta: number;
  lastExhaustedAtMs: number | null;
  lastExhaustedReason: string | null;
};

export type PlaybookStatus = {
  observedAt: number | null;
  capacity: DriverCapacityState | null;
};

const MAX_TIME_MS = 8640000000000000;
const MAX_REASON_LENGTH = 2048;

function ensure(condition: unknown): asserts condition {
  if (!condition) throw new ContractError("Invalid playbook status response");
}

function timestampOrNull(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  ensure(typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_TIME_MS);
  return value;
}

function reasonOrNull(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  ensure(typeof value === "string" && value.length <= MAX_REASON_LENGTH);
  return value;
}

/** Validates `GET /api/playbooks/status` and extracts the driver's `.capacity` telemetry. */
export function adaptPlaybookStatus(raw: unknown): PlaybookStatus {
  ensure(isRecord(raw));
  const observedAt = timestampOrNull(raw.server_time_ms ?? raw.observed_at_ms);
  if (raw.capacity === undefined || raw.capacity === null) {
    return { observedAt, capacity: null };
  }
  ensure(isRecord(raw.capacity));
  ensure(typeof raw.capacity.last_quantum_exhausted === "boolean");
  ensure(typeof raw.capacity.exhausted_quanta === "number" && Number.isSafeInteger(raw.capacity.exhausted_quanta) && raw.capacity.exhausted_quanta >= 0);
  return {
    observedAt,
    capacity: {
      lastQuantumExhausted: raw.capacity.last_quantum_exhausted,
      exhaustedQuanta: raw.capacity.exhausted_quanta,
      lastExhaustedAtMs: timestampOrNull(raw.capacity.last_exhausted_at_ms),
      lastExhaustedReason: reasonOrNull(raw.capacity.last_exhausted_reason),
    },
  };
}
