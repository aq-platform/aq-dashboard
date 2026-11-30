import type { TerminalIdentity } from './wire/terminalTail';
import { terminalJson } from './terminalClient';
import { expect, it, vi } from 'vitest';
import { liveAttempt } from './nativeTerminalClient';
import { apiSend } from './client';
vi.mock('./terminalClient', () => ({ terminalJson: vi.fn() }));
vi.mock('./client', () => ({ apiSend: vi.fn() }));
const id = (n: number) => `10000000-0000-4000-8000-00000000000${n}`;
const terminal: TerminalIdentity = { terminal_id: id(1), epoch: 1, session: { kind: 'remote', node_id: id(2), boot_id: id(3), attempt_id: id(4), assignment_generation: 1, session_id: id(5) } };
const info = (input_enabled: boolean) => ({ terminal, session_revision: 2, input_mode: 'finite_v1', terminal_policy: { input_enabled, max_input_bytes: 4096, max_pending_input_bytes: 32768 }, disconnected: false, control: { terminal, session_revision: 2, generation: 0, lease: null, fence_acknowledged: false, input_paused: false } });
const answer = (body: unknown) => vi.mocked(terminalJson).mockResolvedValueOnce({ body, serverTime: 1 });
it('a sandboxed attempt (output-only finite policy) is served by its live attempt stream', async () => {
  vi.mocked(apiSend).mockClear();
  answer(info(false));
  expect(await liveAttempt(id(1), new AbortController().signal)).toEqual({ id: id(4), finiteInput: false });
  expect(apiSend).not.toHaveBeenCalled();
  expect(vi.mocked(terminalJson).mock.calls[0]?.[0]).toBe(`/api/v1/terminals/${id(1)}`);
});
it('the live ms1 attempt terminals (finite_v1, input off) take the live attach', async () => {
  // GET /api/v1/terminals/{id} for the Codex and Claude attempts on 2026-11-29, ids replaced.
  answer({ terminal, session_revision: 4, input_mode: 'finite_v1', disconnected: false, last_peer_observed_at_ms: 1795989808040, last_output_observed_at_ms: 1795989808040,
    terminal_policy: { host: 'tmux', input_enabled: false, max_input_bytes: 4096, max_pending_input_bytes: 32768, max_frame_bytes: 65536, replay_bytes: 1048576 },
    control: { terminal, session_revision: 4, generation: 0, lease: null, fence_acknowledged: false, input_paused: false } });
  expect(await liveAttempt(id(1), new AbortController().signal)).toEqual({ id: id(4), finiteInput: false });
});
it('keeps finite input on its relay and declines unavailable terminal information', async () => {
  answer(info(true));
  expect(await liveAttempt(id(1), new AbortController().signal)).toEqual({ id: id(4), finiteInput: true });
  vi.mocked(terminalJson).mockRejectedValueOnce(new Error('offline'));
  expect(await liveAttempt(id(1), new AbortController().signal)).toBeNull();
});
