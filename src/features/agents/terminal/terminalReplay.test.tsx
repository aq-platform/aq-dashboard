/**
 * Replays byte streams recorded from real Claude Code and Codex sessions through the
 * dashboard's terminal (the real `InteractiveTerminal`, transports and xterm.js) and
 * compares the screen with tmux's own `capture-pane` of the same pane.
 *
 * `viewer` is what the worker's PTY viewer (`attach-session -f read-only,ignore-size`
 * on a PTY of the pane's size) reads: the live attempt attach. `raw` is the pane's
 * output (`pipe-pane`): what the Watch tail carries. See fixtures/*.json `setup`.
 */
import { createHash } from 'node:crypto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen as page, waitFor } from '@testing-library/react';
import { Terminal } from '@xterm/xterm';
import { InteractiveTerminal, type TerminalPaneProps } from '../InteractiveTerminal';
import { ApiError, apiSend } from '../../../api/client';
import { terminalJson } from '../../../api/terminalClient';
import claude from './fixtures/claude-attempt.json';
import codex from './fixtures/codex-attempt.json';
import vs16 from './fixtures/tmux-vs16.json';
import { expectedTmuxScreen, readTmuxScreen } from './fixtures/tmuxVs16Screen';
import { matchTmuxCharacterWidths } from './terminalSetup';

type Recording = typeof claude;
const recordings = [['claude', claude], ['codex', codex]] as const;

const mocks = vi.hoisted(() => ({ terminals: [] as Terminal[], pane: { cols: 80, rows: 24 }, control: false }));
vi.mock('@xterm/xterm', async original => {
  const xterm = await original<typeof import('@xterm/xterm')>();
  class Recorded extends xterm.Terminal {
    constructor(options?: ConstructorParameters<typeof xterm.Terminal>[0]) { super(options); mocks.terminals.push(this); }
  }
  return { ...xterm, Terminal: Recorded };
});
// The dashboard pane: smaller than the agent's 100×30 pane, as in a split view or on a phone.
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { activate() {} dispose() {} proposeDimensions() { return mocks.pane; } } }));
vi.mock('../../../app/session', () => ({ useSession: () => ({
  bootstrap: { capability: () => ({ enabled: mocks.control }), principal: { displayName: 'Owner' } },
  queryContext: { principalId: 'owner', authorizationRevision: '1', contractVersion: '1' },
}) }));
vi.mock('../../../api/client', async original => ({ ...await original<typeof import('../../../api/client')>(), apiSend: vi.fn() }));
vi.mock('../../../api/terminalClient', () => ({ terminalJson: vi.fn() }));

const decode = (value: string) => Uint8Array.from(Buffer.from(value, 'base64'));
const text = (value: string) => Uint8Array.from(Buffer.from(value, 'utf8'));
const viewerChunks = (recording: Recording) => recording.viewer.map(decode);
const rawBytes = (recording: Recording) => decode(recording.raw);
const concat = (chunks: Uint8Array[]) => { const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0)); let at = 0; for (const c of chunks) { all.set(c, at); at += c.length; } return all; };
const trimmed = (rows: string[]) => { const out = rows.map(row => row.trimEnd()); while (out.length && !out.at(-1)) out.pop(); return out; };

function screenOf(term: Terminal): string[] {
  const buffer = term.buffer.active;
  return trimmed(Array.from({ length: term.rows }, (_, y) => buffer.getLine(buffer.baseY + y)?.translateToString(true) ?? ''));
}
/** An independent render: a fresh xterm with the dashboard's character widths, written in one piece. */
async function referenceRender(bytes: Uint8Array, [cols, rows]: number[]) {
  const term = new Terminal({ cols, rows, allowProposedApi: true, scrollback: 2000 });
  matchTmuxCharacterWidths(term);
  await new Promise<void>(resolve => term.write(bytes, resolve));
  const lines = screenOf(term); term.dispose(); return lines;
}
/** Chunks cut inside multi-byte UTF-8 characters, as a PTY read or a WebSocket frame may be. */
function splitInsideCharacters(chunks: Uint8Array[], every = 48) {
  const out: Uint8Array[] = [];
  for (const chunk of chunks) {
    let start = 0;
    for (let i = 1; i < chunk.length; i++) {
      const continuation = (chunk[i]! & 0xc0) === 0x80;
      if (continuation && i - start >= every) { out.push(chunk.subarray(start, i)); start = i; }
    }
    out.push(chunk.subarray(start));
  }
  return out;
}

class Socket {
  static OPEN = 1; static instances: Socket[] = [];
  readyState = 1; bufferedAmount = 0; binaryType = ''; sent: (string | Uint8Array)[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null;
  constructor(readonly url: string) { Socket.instances.push(this); }
  send(value: string | Uint8Array) { this.sent.push(value); }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.onclose?.(); }
  ready(columns: number, rows: number) { this.onmessage?.({ data: JSON.stringify({ kind: 'ready', server_time_ms: 1000, columns, rows }) }); }
  output(chunks: Uint8Array[]) { for (const chunk of chunks) this.onmessage?.({ data: chunk.slice().buffer }); }
  typed() { return this.sent.filter(value => typeof value !== 'string' || JSON.parse(value).kind !== 'repaint'); }
}

const id = (n: number) => `10000000-0000-4000-8000-00000000000${n}`;
const terminal = { terminal_id: id(1), epoch: 1, session: { kind: 'remote', node_id: id(2), boot_id: id(3), attempt_id: id(4), assignment_generation: 1, session_id: id(5) } };
const info = (inputEnabled: boolean) => ({ terminal, session_revision: 2, input_mode: 'finite_v1', disconnected: false,
  terminal_policy: { input_enabled: inputEnabled, max_input_bytes: 4096, max_pending_input_bytes: 32768 },
  control: { terminal, session_revision: 2, generation: 0, lease: null, fence_acknowledged: false, input_paused: false } });

type Frame = { sequence: number; bytes: Uint8Array };
/** A Watch tail server over `frames`; `pages` lists the frames each read may return (in order), then idles. */
function serveWatch(frames: Frame[], options: { gapsBefore?: number; failAfterFirstPage?: boolean } = {}) {
  let expiry = 15000, failed = false, pages = 0;
  vi.mocked(terminalJson).mockImplementation(async (path, _signal, body) => {
    const command = body as { kind: string; body: Record<string, unknown> } | undefined;
    if (command?.kind === 'watch') {
      expiry = command.body.expires_at_ms as number;
      return { serverTime: 1000, body: { kind: 'watch', body: { terminal, operation_id: command.body.operation_id, subscription_id: id(6), session_revision: 2, expires_at_ms: expiry } } };
    }
    if (!path.includes('/tail?')) return { serverTime: 1000, body: info(true) };
    const after = Number(new URL(path, 'http://x').searchParams.get('after_sequence'));
    if (options.failAfterFirstPage && pages === 1 && !failed) { failed = true; throw new ApiError('transport', 'Terminal request could not reach AQ'); }
    pages++;
    const page = frames.filter(frame => frame.sequence > after).slice(0, 8);
    const gaps = options.gapsBefore && page[0]?.sequence === options.gapsBefore ? [{ terminal, first_missing: after + 1, last_missing: options.gapsBefore - 1 }] : [];
    const last = page.at(-1)?.sequence ?? after;
    return { serverTime: 1000, body: {
      terminal, subscription_id: id(6), session_revision: 2, expires_at_ms: expiry, server_time_ms: 1000, last_observed_at_ms: 1000,
      availability: 'resident_tail', disconnected: false, initial_incomplete: true, grid: [100, 30], next_sequence: last,
      more: frames.some(frame => frame.sequence > last), gaps,
      frames: page.map(frame => ({ terminal, sequence: frame.sequence, byte_length: frame.bytes.length, bytes: [...frame.bytes], digest: createHash('sha256').update(frame.bytes).digest('hex') })),
    } };
  });
}
const framesOf = (bytes: Uint8Array, size: number, first = 1): Frame[] =>
  Array.from({ length: Math.ceil(bytes.length / size) }, (_, n) => ({ sequence: first + n, bytes: bytes.subarray(n * size, (n + 1) * size) }));

let client: QueryClient;
let rectSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  mocks.terminals = []; mocks.pane = { cols: 80, rows: 24 }; mocks.control = false; Socket.instances = [];
  vi.stubGlobal('WebSocket', Socket);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  rectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 900, bottom: 500, width: 900, height: 500, toJSON() {} } as DOMRect);
  vi.mocked(apiSend).mockReset().mockResolvedValue({ generation: 7 });
  vi.mocked(terminalJson).mockReset();
  client = new QueryClient();
});
afterEach(() => { rectSpy.mockRestore(); vi.unstubAllGlobals(); client.clear(); });

async function mountTerminal(props?: Partial<TerminalPaneProps>) {
  const view = render(<QueryClientProvider client={client}><InteractiveTerminal terminalId={id(1)} name="Agent" {...props} /></QueryClientProvider>);
  await waitFor(() => expect(mocks.terminals).toHaveLength(1));
  return { ...view, term: mocks.terminals[0]! };
}
async function liveAttach() {
  vi.mocked(terminalJson).mockResolvedValue({ body: info(false), serverTime: 1000 });
  const view = await mountTerminal();
  await waitFor(() => expect(Socket.instances).toHaveLength(1));
  expect(new URL(Socket.instances[0]!.url).pathname).toBe(`/api/attempt-terminals/${id(4)}/terminal/live`);
  return { ...view, socket: Socket.instances[0]! };
}
const settles = async (term: Terminal, expected: string[]) => waitFor(() => expect(screenOf(term)).toEqual(trimmed(expected)), { timeout: 10_000 });

describe.each(['agent', 'supervisor'])('%s pane: patched tmux VS16', view => {
  test.each(['workerRows', 'rightEdgeWrap'] as const)('%s preserves cells and cursor across live and redraw', async name => {
    const supervisor = view === 'supervisor';
    vi.mocked(terminalJson).mockResolvedValue({ body: info(false), serverTime: 1000 });
    const { term } = await mountTerminal(supervisor ? { name: 'Supervisor', supervisorId: id(7) } : undefined);
    await waitFor(() => expect(Socket.instances).toHaveLength(1));
    const socket = Socket.instances[0]!;
    expect(new URL(socket.url).pathname).toBe(supervisor
      ? `/api/supervisors/${id(7)}/terminal/live`
      : `/api/attempt-terminals/${id(4)}/terminal/live`);

    const capture = vs16.captures[name];
    const [cols, rows] = vs16.grid as [number, number];
    const expected = expectedTmuxScreen(name);
    const replay = async (chunks: string[]) => {
      const bytes = chunks.map(decode);
      act(() => socket.ready(cols, rows));
      await waitFor(() => expect(screenOf(term)).toEqual([]));
      // Split the UTF-8 so xterm receives the warning and VS16 in separate writes.
      act(() => socket.output(splitInsideCharacters(bytes, 1)));
      await waitFor(() => expect(readTmuxScreen(term)).toEqual(expected));
      return readTmuxScreen(term);
    };
    const live = await replay(capture.live);
    fireEvent.click(page.getByRole('button', { name: 'Repaint' }));
    const redraw = await replay([capture.redraw]);
    expect(redraw).toEqual(live);
    expect(socket.typed()).toEqual([]);
  });
});

describe.each(recordings)('%s attempt: live tmux attach', (_name, recording) => {
  test('renders on the grid of the ready frame, not the smaller dashboard pane, matching tmux exactly', async () => {
    const { term, socket, unmount } = await liveAttach();
    act(() => { socket.ready(100, 30); socket.output(viewerChunks(recording)); });
    await settles(term, recording.reference);
    expect([term.cols, term.rows]).toEqual(recording.grid);
    // The agent's pane is never resized by a viewer, and the viewer's device queries are never answered as input.
    expect(socket.sent).toEqual([]);
    unmount();
  });

  test('UTF-8 characters split across frames render exactly', async () => {
    const { term, socket, unmount } = await liveAttach();
    const chunks = splitInsideCharacters(viewerChunks(recording));
    expect(chunks.length).toBeGreaterThan(recording.viewer.length);
    act(() => { socket.ready(100, 30); socket.output(chunks); });
    await settles(term, recording.reference);
    unmount();
  });

  test('a repaint after output cut inside an OSC title replaces the screen exactly', async () => {
    const { term, socket, unmount } = await liveAttach();
    const chunks = viewerChunks(recording);
    act(() => { socket.ready(100, 30); socket.output([...chunks.slice(0, 2), text('\x1b]0;✳ Claude Code — a title cut by the old attachment')]); });
    await waitFor(() => expect(page.getByRole('button', { name: 'Repaint' })).toBeEnabled());
    fireEvent.click(page.getByRole('button', { name: 'Repaint' }));
    act(() => { socket.ready(100, 30); socket.output(chunks); });
    await settles(term, recording.reference);
    unmount();
  });

  test('a repaint after output cut inside a CSI does not move the fresh paint', async () => {
    const { term, socket, unmount } = await liveAttach();
    const chunks = viewerChunks(recording);
    act(() => { socket.ready(100, 30); socket.output([chunks[0]!, Uint8Array.of(0x1b, 0x5b, 0x33, 0x38, 0x3b, 0x35, 0x3b)]); });
    await waitFor(() => expect(page.getByRole('button', { name: 'Repaint' })).toBeEnabled());
    fireEvent.click(page.getByRole('button', { name: 'Repaint' }));
    // A fresh paint that starts with text: a stale CSI would consume its first letter as a final byte.
    act(() => { socket.ready(100, 30); socket.output([text('Header\r\n'), ...chunks]); });
    await settles(term, recording.reference);
    expect(socket.typed()).toEqual([]);
    unmount();
  });
});

/** How far before the end of a recording a replay window starts: within the agent's last output. */
const IDLE_TAIL = 512;

describe.each(recordings)('%s attempt: Watch tail replay', (_name, recording) => {
  const raw = rawBytes(recording);
  // The legacy tmux captures include a blank where the wide glyph's padding
  // belongs. A Watch tail carries the app's bytes, so xterm creates that cell.
  const reference = recording.reference.map(line => line.replace('⚠️  box', '⚠️ box'));

  test('the complete stream in frames split inside sequences and UTF-8 characters matches tmux exactly', async () => {
    serveWatch(framesOf(raw, 997));
    const { term, unmount } = await mountTerminal();
    await settles(term, reference);
    const buffer = term.buffer.active;
    const prompt = buffer.getLine(buffer.baseY + reference.findIndex(line => line.includes('⚠️ box')))!;
    expect(prompt.getCell(65)?.getWidth()).toBe(2);
    expect(prompt.getCell(66)?.getWidth()).toBe(0);
    expect(prompt.getCell(68)?.getChars()).toBe('b');
    unmount();
  });

  test('a resident replay that starts inside an escape sequence shows no debris', async () => {
    // The retained window begins two bytes into a CSI of the agent's last output; it is idle
    // afterwards, so nothing repaints over the start of the replay.
    const cut = raw.lastIndexOf(0x1b, raw.length - IDLE_TAIL) + 2;
    const tail = raw.subarray(cut);
    serveWatch(framesOf(tail, 997, 500));
    const { term, unmount } = await mountTerminal();
    const boundary = tail.indexOf(0x1b);
    await settles(term, await referenceRender(tail.subarray(boundary), recording.grid));
    unmount();
  });

  test('a resident replay that starts inside a UTF-8 character shows no replacement character', async () => {
    // The retained window begins one byte into a three-byte character (box drawing, `…`, `❯`).
    const tail = raw.subarray(raw.lastIndexOf(0xe2, raw.length - IDLE_TAIL) + 1);
    serveWatch(framesOf(tail, 997, 500));
    const { term, unmount } = await mountTerminal();
    const lineFeed = tail.indexOf(0x0a), escape = tail.indexOf(0x1b);
    const boundary = Math.min(...[escape, lineFeed < 0 ? -1 : lineFeed + 1].filter(n => n >= 0));
    await settles(term, await referenceRender(tail.subarray(boundary), recording.grid));
    expect(screenOf(term).join('\n')).not.toContain('�');
    unmount();
  });

  test('after a gap that cut an OSC, the screen restarts cleanly from the next sequence', async () => {
    const before = concat([raw.subarray(0, Math.floor(raw.length / 3)), text('\x1b]0;✳ title cut by the gap')]);
    const resumeAt = raw.lastIndexOf(0x1b, raw.length - IDLE_TAIL) - 5;
    const after = raw.subarray(resumeAt);
    const head = framesOf(before, 997);
    const gapEnd = head.length + 10;
    serveWatch([...head, ...framesOf(after, 997, gapEnd + 1)], { gapsBefore: gapEnd + 1 });
    const { term, unmount } = await mountTerminal();
    await settles(term, await referenceRender(after.subarray(after.indexOf(0x1b)), recording.grid));
    unmount();
  });

  test('a reconnect resumes the same stream without a restart, matching tmux exactly', async () => {
    serveWatch(framesOf(raw, 997), { failAfterFirstPage: true });
    const { term, unmount } = await mountTerminal();
    await settles(term, reference);
    unmount();
  });
});
