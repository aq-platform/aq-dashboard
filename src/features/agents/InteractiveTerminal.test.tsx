import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TerminalState } from '../../api/interactiveTerminalClient';
import { InteractiveTerminal } from './InteractiveTerminal';

const mocks = vi.hoisted(() => ({
  allowControl: false, lines: [] as string[],
  onData: undefined as ((value: string) => void) | undefined,
  state: undefined as ((value: TerminalState) => void) | undefined,
  close: vi.fn(), sendInput: vi.fn(), sendEscape: vi.fn(), repaint: vi.fn(), resize: vi.fn(), dispose: vi.fn(),
  live: null as null | { id: string; finiteInput: boolean }, manual: [] as unknown[][],
  modes: { mouseTrackingMode: 'none' },
  written: [] as unknown[], write: undefined as ((bytes: Uint8Array) => Promise<void>) | undefined,
}));
vi.mock('../../app/session', () => ({ useSession: () => ({
  bootstrap: { capability: () => ({ enabled: true }), principal: { displayName: 'Owner' } },
  queryContext: { principalId: 'owner', authorizationRevision: '1', contractVersion: '1' },
}) }));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { proposeDimensions() { return undefined; } } }));
vi.mock('@xterm/xterm', () => ({ Terminal: class {
  rows = 24; cols = 80; options = {}; unicode = { activeVersion: '6', register() {} }; modes = mocks.modes; element = document.createElement('div'); textarea = document.createElement('textarea');
  buffer = { active: { get baseY() { return 0; }, get length() { return mocks.lines.length; }, getLine: (i: number) => ({ translateToString: () => mocks.lines[i] ?? '' }) } };
  parser = { registerOscHandler: () => ({ dispose() {} }), registerCsiHandler: () => ({ dispose() {} }), registerDcsHandler: () => ({ dispose() {} }) };
  loadAddon() {} open() {} attachCustomKeyEventHandler() {} onData(fn: (value: string) => void) { mocks.onData = fn; return { dispose() {} }; }
  resize(cols: number, rows: number) { this.cols = cols; this.rows = rows; mocks.resize(cols, rows); }
  onBinary() { return { dispose() {} }; } onResize() { return { dispose() {} }; }
  write(data: unknown, done?: () => void) { mocks.written.push(data); done?.(); }
  dispose() { mocks.dispose(); } scrollLines() {} focus() {}
} }));
// A running native terminal is opened through the native chooser (finite relay or live attempt stream).
const { connection } = vi.hoisted(() => ({ connection: (options: { allowControl: boolean; state: typeof mocks.state; write: typeof mocks.write }) => {
  mocks.allowControl = options.allowControl; mocks.state = options.state; mocks.write = options.write;
  return { close: mocks.close, sendInput: mocks.sendInput, sendEscape: mocks.sendEscape, repaint: mocks.repaint, release: vi.fn() };
} }));
vi.mock('../../api/nativeTerminalClient', () => ({
  liveAttempt: async () => mocks.live,
  attemptTerminalPath: (id: string) => `/api/attempt-terminals/${id}/terminal`,
  connectNativeTerminal: connection,
}));
vi.mock('../../api/manualTerminalClient', () => ({ connectManualTerminal: (options: Parameters<typeof connection>[0], ...rest: unknown[]) => {
  mocks.manual.push(rest); return connection(options);
} }));
beforeEach(() => { mocks.live = null; mocks.manual = []; mocks.state = undefined; mocks.modes.mouseTrackingMode = 'none'; });

test('ending a live terminal preserves its latest visible screen and fences input', async () => {
  mocks.lines = ['Earlier observation'];
  mocks.close.mockReset().mockImplementation(() => { mocks.lines = []; });
  mocks.sendInput.mockReset(); mocks.dispose.mockReset();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (inputEnabled: boolean) => <QueryClientProvider client={client}><InteractiveTerminal terminalId="term-1" name="Agent" compact inputEnabled={inputEnabled} /></QueryClientProvider>;
  const { rerender, unmount } = render(view(true));
  await waitFor(() => expect(mocks.state).toBeDefined());
  act(() => mocks.state?.({ message: 'Disconnected', connected: false, controlling: false, canControl: false, paused: false }));
  act(() => mocks.state?.({ message: 'Connected', connected: true, controlling: true, canControl: true, paused: false }));
  mocks.lines = ['Latest output', 'Still visible'];
  rerender(view(false));
  const observation = screen.getByRole('figure', { name: 'Last observation' });
  expect(observation.querySelector('pre')).toHaveTextContent('Latest output Still visible');
  expect(observation).not.toHaveTextContent('Earlier observation');
  expect(screen.getByText('Ended')).toBeVisible();
  expect(mocks.close).toHaveBeenCalledTimes(1);
  expect(mocks.dispose).not.toHaveBeenCalled();
  act(() => mocks.onData?.('x'));
  expect(mocks.sendInput).not.toHaveBeenCalled();
  unmount(); client.clear();
});

test('an observed task terminal renders the pane grid and keeps mouse and repaint out of keyboard input', async () => {
  mocks.resize.mockClear(); mocks.sendInput.mockClear(); mocks.repaint.mockClear();
  const client = new QueryClient();
  const { container, unmount } = render(<QueryClientProvider client={client}><InteractiveTerminal terminalId="task-term" name="Agent" /></QueryClientProvider>);
  await waitFor(() => expect(mocks.state).toBeDefined());
  try {
    act(() => mocks.state?.({ message: 'Connected', connected: true, controlling: true, canControl: true, paused: false, canRepaint: true, grid: { columns: 120, rows: 40 } }));
    expect(mocks.resize).toHaveBeenCalledExactlyOnceWith(120, 40);
    const captured = container.querySelector('[data-fixed]')!;
    const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 30 });
    fireEvent(captured, wheel);
    expect(wheel.defaultPrevented).toBe(true);
    act(() => mocks.onData?.('\x1b[<43;37;5M'));
    fireEvent.click(screen.getByRole('button', { name: 'Repaint' }));
    expect(mocks.repaint).toHaveBeenCalledOnce();
    expect(mocks.sendInput).not.toHaveBeenCalled();
    act(() => mocks.onData?.('\x1b[D'));
    expect(mocks.sendInput).toHaveBeenCalledExactlyOnceWith(new TextEncoder().encode('\x1b[D'));
  } finally { unmount(); client.clear(); }
});

test('a running attempt is a live tmux attach drawn on its ready grid: the wheel stays in the viewer, nothing reaches the agent but keys', async () => {
  mocks.live = { id: 'attempt-1', finiteInput: false };
  mocks.resize.mockClear(); mocks.sendInput.mockClear(); mocks.sendEscape.mockClear();
  const client = new QueryClient();
  const { container, unmount } = render(<QueryClientProvider client={client}><InteractiveTerminal terminalId="task-term" name="Agent" /></QueryClientProvider>);
  await waitFor(() => expect(mocks.state).toBeDefined());
  try {
    expect(mocks.manual).toEqual([['/api/attempt-terminals/attempt-1/terminal', 'attempt']]);
    act(() => mocks.state?.({ message: 'Connected', connected: true, controlling: true, canControl: true, paused: false, canRepaint: true, grid: { columns: 120, rows: 40 } }));
    // The worker's viewer PTY has the agent pane's size; its bytes are only valid on that grid.
    expect(mocks.resize).toHaveBeenLastCalledWith(120, 40);
    expect(container.querySelector('[data-fixed]')).not.toBeNull();
    const host = container.querySelector('[data-interactive-terminal] .host')!;
    const wheel = () => { const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 30 }); fireEvent(host, event); return event.defaultPrevented; };
    // The wheel scrolls the viewer; it never becomes arrow keys or mouse reports for the agent.
    expect(wheel()).toBe(true);
    act(() => mocks.onData?.('\x1b[<64;37;5M'));
    act(() => mocks.onData?.('\x1b[I'));
    expect(mocks.sendInput).not.toHaveBeenCalled();
    act(() => mocks.onData?.('y'));
    expect(mocks.sendInput).toHaveBeenCalledExactlyOnceWith(new TextEncoder().encode('y'));
    expect(screen.getByText('Live tmux session')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Repaint' })).toBeVisible();
  } finally { unmount(); client.clear(); }
});

test('a character whose UTF-8 bytes arrive in two output frames is rendered whole', async () => {
  mocks.written = [];
  const client = new QueryClient();
  const { unmount } = render(<QueryClientProvider client={client}><InteractiveTerminal terminalId="shell-1" name="Shell" hostShell /></QueryClientProvider>);
  try {
    await act(async () => { await mocks.write?.(Uint8Array.of(0x41, 0xe2, 0x80)); await mocks.write?.(Uint8Array.of(0x94, 0x42)); });
    expect(mocks.written.join('')).toBe('A\u2014B');
  } finally { unmount(); client.clear(); }
});

test('a caller that hosts the repaint control gets it instead of the footer button', async () => {
  mocks.repaint.mockClear();
  const hosted: Array<(() => void) | null> = [];
  const onRepaint = (repaint: (() => void) | null) => { hosted.push(repaint); };
  const client = new QueryClient();
  const { unmount } = render(<QueryClientProvider client={client}><InteractiveTerminal terminalId="shell-1" name="Shell" hostShell onRepaint={onRepaint} /></QueryClientProvider>);
  try {
    await waitFor(() => expect(mocks.state).toBeDefined());
    act(() => mocks.state?.({ message: 'Connected', connected: true, controlling: true, canControl: true, paused: false, canRepaint: true }));
    expect(screen.queryByRole('button', { name: 'Repaint' })).toBeNull();
    act(() => hosted.at(-1)?.());
    expect(mocks.repaint).toHaveBeenCalledOnce();
    act(() => mocks.state?.({ message: 'Repainting terminal…', connected: true, controlling: false, canControl: true, paused: false, canRepaint: false }));
    expect(hosted.at(-1)).toBeNull();
  } finally { unmount(); client.clear(); }
});

test('a finite keyboard grant takes priority over the default for older headless workers', async () => {
  mocks.live = { id: 'attempt-1', finiteInput: true };
  const client = new QueryClient();
  const { unmount } = render(<QueryClientProvider client={client}>
    <InteractiveTerminal terminalId="task-term" name="Agent" watchByDefault />
  </QueryClientProvider>);
  try {
    await waitFor(() => expect(mocks.state).toBeDefined());
    expect(mocks.manual).toEqual([]);
    expect(mocks.allowControl).toBe(true);
    act(() => mocks.state?.({ message: 'You have control', connected: true, controlling: true, canControl: true, paused: false }));
    expect(screen.getByText(/Type to interact/)).toBeInTheDocument();
  } finally { unmount(); client.clear(); }
});
