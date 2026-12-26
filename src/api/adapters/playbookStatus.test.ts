import { adaptPlaybookStatus } from "./playbookStatus";

test("adapts driver capacity telemetry from /api/playbooks/status", () => {
  expect(adaptPlaybookStatus({
    server_time_ms: 1793448000000,
    capacity: {
      last_quantum_exhausted: true,
      exhausted_quanta: 3,
      last_exhausted_at_ms: 1793447940000,
      last_exhausted_reason: "the driver gate, held by a manual admission",
    },
  })).toEqual({
    observedAt: 1793448000000,
    capacity: {
      lastQuantumExhausted: true,
      exhaustedQuanta: 3,
      lastExhaustedAtMs: 1793447940000,
      lastExhaustedReason: "the driver gate, held by a manual admission",
    },
  });

  expect(adaptPlaybookStatus({
    capacity: {
      last_quantum_exhausted: false,
      exhausted_quanta: 0,
      last_exhausted_at_ms: null,
      last_exhausted_reason: null,
    },
  })).toEqual({
    observedAt: null,
    capacity: {
      lastQuantumExhausted: false,
      exhaustedQuanta: 0,
      lastExhaustedAtMs: null,
      lastExhaustedReason: null,
    },
  });
});

test("tolerates absent capacity field and rejects invalid shapes", () => {
  expect(adaptPlaybookStatus({ ok: true })).toEqual({ observedAt: null, capacity: null });
  expect(() => adaptPlaybookStatus(null)).toThrow(/Contract violation/);
  expect(() => adaptPlaybookStatus({ capacity: { last_quantum_exhausted: "yes", exhausted_quanta: 0 } })).toThrow(/Contract violation/);
  expect(() => adaptPlaybookStatus({ capacity: { last_quantum_exhausted: false, exhausted_quanta: -1 } })).toThrow(/Contract violation/);
  expect(() => adaptPlaybookStatus({ capacity: { last_quantum_exhausted: false, exhausted_quanta: 1, last_exhausted_at_ms: -5 } })).toThrow(/Contract violation/);
});
