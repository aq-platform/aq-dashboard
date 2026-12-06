import type { TerminalIdentity } from './wire/terminalTail';
import { terminalJson } from './terminalClient';
import { describe, expect, it, vi } from 'vitest';
import { adaptInteractiveInfo, adaptInputReceipt } from './adapters/terminalControl';
import { connectInteractiveTerminal, MAX_AUTOMATIC_RECONNECTS, TAKEOVER_NOTICE_LOST, TAKEOVER_NOTICE_TOOK, TERMINAL_CADENCE } from './interactiveTerminalClient';
import { streamBoundary } from './interactiveTerminalProtocol';
import { ApiError } from './client';
import { terminalInputChunks } from './terminalInput';
vi.mock('./terminalClient', () => ({ terminalJson: vi.fn() }));
const terminal: TerminalIdentity = { terminal_id: '10000000-0000-4000-8000-000000000001', epoch: 1, session: { kind: 'central', authority_id: '10000000-0000-4000-8000-000000000002', session_id: '10000000-0000-4000-8000-000000000003', generation: 1 } };
const info = { terminal, session_revision: 2, input_mode: 'finite_v1', terminal_policy: { input_enabled: true, max_input_bytes: 4096, max_pending_input_bytes: 32768 }, disconnected: false, control: { terminal, session_revision: 2, generation: 0, lease: null, fence_acknowledged: false, input_paused: false } };
type FixtureCommand = { kind: string; body: Record<string, unknown> };
type FixtureOperations = Partial<Record<string, (doc: FixtureCommand) => unknown>>;

function terminalTransport(operations: FixtureOperations, tail: () => unknown, info: () => unknown) {
  vi.mocked(terminalJson).mockImplementation(async (path, _signal, body) => {
    const doc = body as FixtureCommand | undefined;
    const handler = doc && operations[doc.kind];
    const read = path.includes('/tail?') ? tail : info;
    return { body: handler ? handler(doc!) : read(), serverTime: 1000 };
  });
}

function fixtureWatch(doc: FixtureCommand) {
  return { kind: 'watch', body: { terminal, operation_id: doc.body.operation_id, subscription_id: '10000000-0000-4000-8000-000000000004', session_revision: 2, expires_at_ms: doc.body.expires_at_ms } };
}

function idleTail(expiry: number) {
  return { terminal, subscription_id: '10000000-0000-4000-8000-000000000004', session_revision: 2, expires_at_ms: expiry, server_time_ms: 1000, last_observed_at_ms: 1000, availability: 'resident_tail', disconnected: false, initial_incomplete: true, grid: null, frames: [], gaps: [], next_sequence: 0, more: false };
}

function fixtureLease(generation: number, lease_id: string) {
  return { terminal, principal_id: 'fixture', lease_id, generation, issued_at_ms: 1000, expires_at_ms: 15000, execution_expires_at_ms: 30000 };
}

describe('v1 terminal renderer v2 transport boundary', () => {
  it('retains the complete identity and refuses foreign control or unsupported input mode', () => {
    expect(adaptInteractiveInfo(info, terminal.terminal_id).control.lease).toBeNull();
    expect(() => adaptInteractiveInfo({ ...info, input_mode: 'epoch_v1' }, terminal.terminal_id)).toThrow();
    expect(() => adaptInteractiveInfo({ ...info, control: { ...info.control, terminal: { ...terminal, epoch: 2 } } }, terminal.terminal_id)).toThrow();
  });
  it('distinguishes uncertain delivery and rejects a foreign operation receipt', () => {
    const receipt = { terminal, operation_id: 'op', disposition: 'delivery_unknown', input_paused: true, observed_at_ms: 10 };
    expect(adaptInputReceipt(receipt, terminal, 'op').disposition).toBe('delivery_unknown');
    expect(() => adaptInputReceipt(receipt, terminal, 'other')).toThrow();
  });
  it('never sends input or resize before explicit acknowledged control', async () => {
    const read = vi.fn(async (_part: string, _fetcher: unknown) => ({ body: info, serverTime: 1000 }));
    const state = vi.fn();
    const c = connectInteractiveTerminal({ terminalId: terminal.terminal_id, allowControl: true, read, write: async () => {}, reset: vi.fn(), state });
    c.sendInput(new Uint8Array([13])); c.sendEscape();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(read.mock.calls.some(call => String(call[0]).startsWith('input'))).toBe(false);
    expect(read.mock.calls.some(call => String(call[0]) === 'resize')).toBe(false);
    c.close();
  });
});

it('allows a fresh user operation after a definitive rejection without replaying queued bytes', async () => {
  let lease: null | Record<string, unknown> = null, generation = 0, expiry = 14000;
  const sent: number[][] = []; const states: string[] = [];
  const uncertainty: boolean[] = [];
  const control = () => ({ ...info.control, generation, lease, fence_acknowledged: lease !== null });
  terminalTransport({
    watch: doc => {
      expiry = doc.body.expires_at_ms as number;
      return fixtureWatch(doc);
    },
    control: doc => {
      generation++;
      lease = fixtureLease(generation, '10000000-0000-4000-8000-000000000005');
      return { kind: 'control', body: { operation_id: doc.body.operation_id, status: control() } };
    },
    input: doc => {
      sent.push(doc.body.bytes as number[]);
      return { kind: 'input', body: { terminal, operation_id: doc.body.operation_id, disposition: sent.length === 1 ? 'rejected' : 'applied', input_paused: false, observed_at_ms: 1000 } };
    },
  }, () => idleTail(expiry), () => ({ ...info, disconnected: lease === null, control: control() }));
  let controlling = false, canControl = false;
  const c = connectInteractiveTerminal({ terminalId: terminal.terminal_id, allowControl: true, read: (_part, fetcher) => fetcher(), write: async () => {}, reset: vi.fn(), state: s => { states.push(s.message); controlling = s.controlling; canControl = s.canControl; uncertainty.push(!!s.inputDeliveryUncertain); } });
  try {
    await vi.waitFor(() => expect(canControl).toBe(true));
    expect(controlling).toBe(true); // Acknowledged automatic control permits intent, never stdin.
    await c.takeControl(); await vi.waitFor(() => expect(controlling).toBe(true));
    c.sendInput(new Uint8Array([65]));
    await vi.waitFor(() => expect(states).toContain('Input rejected — type again'));
    expect(controlling).toBe(true);
    c.sendInput(new Uint8Array([13]));
    await vi.waitFor(() => expect(sent).toEqual([[65], [13]]));
    c.sendInput(Uint8Array.of(27, 91));
    c.sendInput(Uint8Array.of(65));
    expect(states.at(-1)).toBe('Incomplete terminal input — reconnect to type');
    expect(uncertainty.at(-1)).toBe(false);
    expect(sent).toEqual([[65], [13]]);
  } finally { c.close(); }
});

describe('reconnect binding (U11)', () => {
  it('reconnect_rejects_a_changed_terminal_epoch_without_watching', async () => {
    const read = vi.fn(async (_part: string, _fetcher: unknown) => ({ body: { ...info, terminal: { ...terminal, epoch: 2 }, control: { ...info.control, terminal: { ...terminal, epoch: 2 } } }, serverTime: 1000 }));
    const states: { message: string; connected: boolean }[] = []; const reset = vi.fn();
    const c = connectInteractiveTerminal({ terminalId: terminal.terminal_id, allowControl: true, expect: { terminal, session_revision: 2 }, read, write: async () => {}, reset, state: s => states.push(s) });
    try {
      await vi.waitFor(() => expect(states.at(-1)?.message).toMatch(/^Terminal epoch changed/));
      expect(states.some(s => s.connected)).toBe(false);
      expect(read.mock.calls.map(call => call[0])).toEqual(['info']);
      expect(reset).not.toHaveBeenCalled();
    } finally { c.close(); }
  });
  it('reports the observed binding so a reconnect can pin the same identity and epoch', async () => {
    const read = vi.fn(async (part: string, _fetcher: unknown) => { if (part !== 'info') throw new Error('stop'); return { body: info, serverTime: 1000 }; });
    const bindings: unknown[] = [];
    const c = connectInteractiveTerminal({ terminalId: terminal.terminal_id, allowControl: false, expect: { terminal, session_revision: 2 }, read, write: async () => {}, reset: vi.fn(), state: s => bindings.push(s.binding) });
    try { await vi.waitFor(() => expect(bindings).toContainEqual({ terminal, session_revision: 2 })); } finally { c.close(); }
  });
});

describe('watch resilience and cadence (QA N-01, N-02)', () => {
  const subscription = '10000000-0000-4000-8000-000000000004';
  function fake(options: { tail?: (n: number) => unknown | Error; disconnected?: boolean }) {
    let expiry = 14000, tails = 0, watches = 0, infos = 0;
    vi.mocked(terminalJson).mockImplementation(async (path, _signal, body) => {
      const doc = body as { kind?: string; body?: { operation_id?: string; expires_at_ms?: number } } | undefined;
      if (doc?.kind === 'watch') { watches++; expiry = doc.body!.expires_at_ms!; return { body: { kind: 'watch', body: { terminal, operation_id: doc.body!.operation_id, subscription_id: subscription, session_revision: 2, expires_at_ms: expiry } }, serverTime: 1000 }; }
      if (path.includes('/tail?')) { const value = options.tail?.(++tails); if (value instanceof Error) throw value; return { body: { ...(value as object), expires_at_ms: expiry }, serverTime: 1000 }; }
      infos++; return { body: { ...info, disconnected: options.disconnected ?? false }, serverTime: 1000 };
    });
    return { read: ((_part: string, fetcher: () => ReturnType<typeof terminalJson>) => fetcher()) as never, counts: () => ({ tails, watches, infos }) };
  }
  const retained = (n: number, extra: Record<string, unknown> = {}) => ({ terminal, subscription_id: subscription, session_revision: 2, expires_at_ms: 14000, server_time_ms: 1000, last_observed_at_ms: 1000, availability: 'resident_tail', disconnected: false, initial_incomplete: true, grid: null, frames: [], gaps: [], next_sequence: n, more: false, ...extra });
  const unavailable = () => new ApiError('http', 'AQ responded 503', { status: 503, envelope: { request_id: 'r', code: 'unavailable', message: 'temporarily unavailable', retryable: true } });

  it('reconnects automatically after a retryable 503 tail instead of stopping', async () => {
    const t = fake({ tail: n => n === 2 ? unavailable() : retained(0) });
    const messages: string[] = []; const connected: boolean[] = [];
    const c = connectInteractiveTerminal({ terminalId: terminal.terminal_id, allowControl: false, read: t.read, write: async () => {}, reset: vi.fn(), state: s => { messages.push(s.message); connected.push(s.connected); }, reconnectDelay: () => 1 });
    try {
      await vi.waitFor(() => expect(messages.some(m => m.startsWith('Reconnecting… (attempt 1 of 6)'))).toBe(true));
      await vi.waitFor(() => expect(t.counts().tails).toBeGreaterThanOrEqual(3));
      expect(t.counts().watches).toBeGreaterThanOrEqual(2);
      expect(connected.at(-1)).toBe(true);
      expect(messages.some(m => m.startsWith('Disconnected'))).toBe(false);
    } finally { c.close(); }
  });

  it('a non-retryable failure stops for an explicit Reconnect', async () => {
    const t = fake({ tail: () => new ApiError('http', 'AQ responded 403', { status: 403 }) });
    const messages: string[] = [];
    const c = connectInteractiveTerminal({ terminalId: terminal.terminal_id, allowControl: false, read: t.read, write: async () => {}, reset: vi.fn(), state: s => messages.push(s.message), reconnectDelay: () => 1 });
    try {
      await vi.waitFor(() => expect(messages.at(-1)).toBe('Disconnected — reconnect to watch; control released'));
      expect(messages.some(m => m.startsWith('Reconnecting'))).toBe(false);
      expect(t.counts().watches).toBe(1);
    } finally { c.close(); }
  });

  it('gives up after the bounded number of automatic reconnects', async () => {
    const t = fake({ tail: () => unavailable() });
    const messages: string[] = [];
    const c = connectInteractiveTerminal({ terminalId: terminal.terminal_id, allowControl: false, read: t.read, write: async () => {}, reset: vi.fn(), state: s => messages.push(s.message), reconnectDelay: () => 1 });
    try {
      await vi.waitFor(() => expect(messages.at(-1)).toBe('Disconnected — reconnect to watch; control released'));
      expect(t.counts().tails).toBe(MAX_AUTOMATIC_RECONNECTS + 1);
    } finally { c.close(); }
  });

  it('backs off while idle instead of polling every 200 ms', async () => {
    const t = fake({ tail: () => retained(0) });
    const c = connectInteractiveTerminal({ terminalId: terminal.terminal_id, allowControl: false, read: t.read, write: async () => {}, reset: vi.fn(), state: () => {} });
    try {
      await new Promise(resolve => setTimeout(resolve, 1600));
      // 200 ms fixed polling would be ~8 tails; idle backoff (400, 800, 1600…) gives at most 4.
      expect(t.counts().tails).toBeLessThanOrEqual(4);
      expect(t.counts().infos).toBe(1);
    } finally { c.close(); }
  });

  it('stops tailing a disconnected terminal with nothing retained, and restarts its screen once', async () => {
    const reset = vi.fn(); const messages: string[] = [];
    const t = fake({ disconnected: true, tail: () => retained(0, { availability: 'not_retained', disconnected: true }) });
    const c = connectInteractiveTerminal({ terminalId: terminal.terminal_id, allowControl: false, read: t.read, write: async () => {}, reset, state: s => messages.push(s.message) });
    try {
      await vi.waitFor(() => expect(t.counts().tails).toBe(1));
      await new Promise(resolve => setTimeout(resolve, 600));
      expect(t.counts()).toMatchObject({ tails: 1, watches: 1 });
      expect(reset).toHaveBeenCalledTimes(1);
      expect(messages.at(-1)).toBe('Output not retained');
      expect(TERMINAL_CADENCE.dormantMin).toBeGreaterThanOrEqual(5000);
    } finally { c.close(); }
  });
});

describe('auto control and takeover notices (spec 0007 §5.4)', () => {
  const ME = '10000000-0000-4000-8000-000000000005', OTHER = '10000000-0000-4000-8000-0000000000aa';
  const mock = (opts: { initialLease?: Record<string, unknown> | null; failFirstTail?: boolean } = {}) => {
    let lease: null | Record<string, unknown> = opts.initialLease ?? null, generation = 0, expiry = 14000, tails = 0; const controls: unknown[] = [];
    const control = () => ({ ...info.control, generation: lease ? lease.generation : generation, lease, fence_acknowledged: lease !== null });
    terminalTransport({
      watch: doc => {
        expiry = doc.body.expires_at_ms as number;
        return fixtureWatch(doc);
      },
      control: doc => {
        controls.push(doc);
        generation++;
        lease = fixtureLease(generation, ME);
        return { kind: 'control', body: { operation_id: doc.body.operation_id, status: control() } };
      },
    }, () => {
      if (opts.failFirstTail && tails++ === 0) throw new ApiError('http', 'AQ responded 503', { status: 503, envelope: { request_id: 'r', code: 'unavailable', message: 'temporarily unavailable', retryable: true } });
      return idleTail(expiry);
    }, () => ({ ...info, disconnected: lease === null, control: control() }));
    return { controls, setLease: (next: Record<string, unknown> | null) => { lease = next; } };
  };
  const foreign = { terminal, principal_id: 'other', lease_id: OTHER, generation: 1, issued_at_ms: 1000, expires_at_ms: 15000, execution_expires_at_ms: 30000 };
  const connect = (extra: Partial<Parameters<typeof connectInteractiveTerminal>[0]>, states: { controlling: boolean; notice?: string | null; message: string }[]) =>
    connectInteractiveTerminal({ terminalId: terminal.terminal_id, allowControl: true, read: (_part, fetcher) => fetcher(), write: async () => {}, reset: vi.fn(), state: s => states.push(s), reconnectDelay: () => 0, ...extra });

  it('auto control acquires once after the first info', async () => {
    const m = mock(); const states: { controlling: boolean; message: string }[] = [];
    const c = connect({  }, states);
    try {
      await vi.waitFor(() => expect(states.at(-1)?.controlling).toBe(true));
      expect(m.controls).toHaveLength(1);
    } finally { c.close(); }
  });
  it('automatically restores interactive control after reconnecting to the same terminal', async () => {
    const m = mock({ failFirstTail: true }); const states: { controlling: boolean; message: string }[] = [];
    const c = connect({  }, states);
    try {
      await vi.waitFor(() => expect(states.some(s => s.message.startsWith('Reconnecting'))).toBe(true));
      await vi.waitFor(() => expect(vi.mocked(terminalJson).mock.calls.filter(call => String(call[0]).endsWith('/tail?subscription_id=10000000-0000-4000-8000-000000000004&after_sequence=0')).length).toBeGreaterThan(1));
      expect(m.controls).toHaveLength(2);
    } finally { c.close(); }
  });
  it('auto control never runs without terminal.control', async () => {
    const m = mock({ initialLease: foreign }); const states: { controlling: boolean; message: string }[] = [];
    const c = connect({ allowControl: false }, states);
    try {
      await vi.waitFor(() => expect(states.at(-1)?.message).toBe('Waiting for interactive connection'));
      expect(m.controls).toHaveLength(0);
    } finally { c.close(); }
  });
  it('lease taken by another viewer drops control and raises the notice', async () => {
    const m = mock(); const states: { controlling: boolean; notice?: string | null; message: string }[] = [];
    const c = connect({  }, states);
    try {
      await vi.waitFor(() => expect(states.at(-1)?.controlling).toBe(true));
      m.setLease(foreign);
      await vi.waitFor(() => { expect(states.at(-1)?.controlling).toBe(false); expect(states.at(-1)?.notice).toBe(TAKEOVER_NOTICE_LOST); });
    } finally { c.close(); }
  });
  it("taking over another viewer's lease reports it", async () => {
    mock({ initialLease: foreign }); const states: { controlling: boolean; notice?: string | null; message: string }[] = [];
    const c = connect({}, states);
    try {
      await vi.waitFor(() => expect(states.length).toBeGreaterThan(0));
      await vi.waitFor(() => expect(states.at(-1)?.notice).toBe(TAKEOVER_NOTICE_TOOK));
    } finally { c.close(); }
  });
  it('release clears the takeover notice', async () => {
    mock({ initialLease: foreign }); const states: { controlling: boolean; notice?: string | null; message: string }[] = [];
    const c = connect({}, states);
    try {
      await vi.waitFor(() => expect(states.length).toBeGreaterThan(0));
      await vi.waitFor(() => expect(states.at(-1)?.notice).toBe(TAKEOVER_NOTICE_TOOK));
      await c.release();
      expect(states.at(-1)?.notice).toBeNull();
    } finally { c.close(); }
  });
});

describe('terminal input packet boundaries', () => {
  const encode = (text: string) => new TextEncoder().encode(text);

  it('moves a complete escape sequence to the next packet when it crosses the byte cap', () => {
    for (const sequence of ['\x1b[<43;37;5M', '\x1b[1;5D', '\x1bOA', '\x1b[M !!', '\x1b(0']) {
      for (let prefix = 1; prefix < sequence.length; prefix++) {
        const text = 'a'.repeat(4096 - prefix);
        const chunks = terminalInputChunks(encode(text + sequence), 4096);
        expect(chunks?.map(bytes => new TextDecoder().decode(bytes))).toEqual([text, sequence]);
        expect(terminalInputChunks(encode(text + sequence.slice(0, prefix)), 4096)).toBeUndefined();
      }
    }
  });

  it('keeps multibyte paste characters together', () => {
    expect(terminalInputChunks(encode('aa雪🙂'), 5)?.map(bytes => new TextDecoder().decode(bytes))).toEqual(['aa雪', '🙂']);
  });
});

describe('controller-scoped resize', () => {
  const leaseId = '10000000-0000-4000-8000-000000000005';
  type Doc = { kind: string; body: Record<string, unknown> };
  function fake() {
    let lease: null | Record<string, unknown> = null, generation = 0, expiry = 14000;
    const resizes: Doc[] = [], inputs: Doc[] = [];
    const control = () => ({ ...info.control, generation, lease, fence_acknowledged: lease !== null });
    terminalTransport({
      watch: doc => {
        expiry = doc.body.expires_at_ms as number;
        return fixtureWatch(doc);
      },
      control: doc => {
        generation++;
        lease = fixtureLease(generation, leaseId);
        return { kind: 'control', body: { operation_id: doc.body.operation_id, status: control() } };
      },
      resize: doc => {
        resizes.push(doc);
        return { kind: 'resize', body: { terminal, operation_id: doc.body.operation_id, sequence: doc.body.sequence } };
      },
      input: doc => {
        inputs.push(doc);
        return { kind: 'input', body: { terminal, operation_id: doc.body.operation_id, disposition: 'applied', input_paused: false, observed_at_ms: 1000 } };
      },
    }, () => idleTail(expiry), () => ({ ...info, disconnected: lease === null, control: control() }));
    return { resizes, inputs, steal: () => { lease = { ...lease, lease_id: '10000000-0000-4000-8000-000000000006' }; generation++; } };
  }
  const open = (allowControl: boolean) => {
    let controlling = false; const c = connectInteractiveTerminal({ terminalId: terminal.terminal_id, allowControl, read: (_part, fetcher) => fetcher(), write: async () => {}, reset: vi.fn(), state: s => { controlling = s.controlling; } });
    return { c, controlling: () => controlling };
  };
  it('sends the lease-bound resize only from the acknowledged controller, with a rising sequence and no input', async () => {
    const f = fake(); const m = open(true);
    try {
      m.c.resize?.(100, 30); expect(f.resizes).toEqual([]);
      await vi.waitFor(() => expect(m.controlling()).toBe(true));
      m.c.resize?.(100, 30);
      await vi.waitFor(() => expect(f.resizes).toHaveLength(1));
      m.c.resize?.(90, 24);
      await vi.waitFor(() => expect(f.resizes).toHaveLength(2));
      const [first, second] = f.resizes.map(r => r.body);
      expect(first).toMatchObject({ terminal, lease_id: leaseId, expected_controller_generation: 1, expected_session_revision: 2, columns: 100, rows: 30 });
      expect(second).toMatchObject({ columns: 90, rows: 24 });
      expect(Number(second!.sequence)).toBeGreaterThan(Number(first!.sequence));
      expect(first!.operation_id).not.toBe(second!.operation_id);
      expect(Number(first!.expires_at_ms) - 1000).toBeLessThanOrEqual(2000);
      expect(f.inputs).toEqual([]);
    } finally { m.c.close(); }
  });
  it('keeps only the latest size while one is in flight and clamps to the server bounds', async () => {
    const f = fake(); const m = open(true);
    try {
      await vi.waitFor(() => expect(m.controlling()).toBe(true));
      m.c.resize?.(100, 30); m.c.resize?.(101, 31); m.c.resize?.(5000, 0);
      await vi.waitFor(() => expect(f.resizes.length).toBeGreaterThanOrEqual(2));
      expect(f.resizes.at(-1)!.body).toMatchObject({ columns: 1000, rows: 1 });
      expect(f.resizes.some(r => r.body.columns === 101)).toBe(false);
    } finally { m.c.close(); }
  });
  it('never resizes from a watcher without control, or after the lease is replaced', async () => {
    const f = fake(); const watcher = open(false);
    try {
      await new Promise(resolve => setTimeout(resolve, 20));
      watcher.c.resize?.(100, 30); await new Promise(resolve => setTimeout(resolve, 20));
      expect(f.resizes).toEqual([]);
    } finally { watcher.c.close(); }
    const g = fake(); const m = open(true);
    try {
      await vi.waitFor(() => expect(m.controlling()).toBe(true));
      g.steal();
      await vi.waitFor(() => expect(m.controlling()).toBe(false), { timeout: 4000 });
      m.c.resize?.(100, 30); await new Promise(resolve => setTimeout(resolve, 20));
      expect(g.resizes).toEqual([]);
    } finally { m.c.close(); }
  });
});

describe('joining a stream mid-way', () => {
  const at = (text: string) => streamBoundary(Uint8Array.from(text, c => c.charCodeAt(0)));
  it('starts at the first ESC or after the first line feed, never inside a sequence or character', () => {
    expect(at('\x1b[2J')).toBe(0);
    expect(at('38;5;245mtext\x1b[0m')).toBe(13);
    expect(at('\x94\x80 tail\r\nnext')).toBe(9);
    expect(at('title\x07\x1b[H')).toBe(6);
    expect(at('no boundary yet')).toBe(-1);
  });
});
