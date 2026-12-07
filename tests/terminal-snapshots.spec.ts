import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import claude from '../src/features/agents/terminal/fixtures/claude-attempt.json' with { type: 'json' };
import codex from '../src/features/agents/terminal/fixtures/codex-attempt.json' with { type: 'json' };
import vs16 from '../src/features/agents/terminal/fixtures/tmux-vs16.json' with { type: 'json' };
import { expectedTmuxScreen, type readTmuxScreen } from '../src/features/agents/terminal/fixtures/tmuxVs16Screen';

// Browser-level transport + actual xterm parser, with deterministic protocol-v1
// capture-pane examples below, plus the repository recordings in the final tests.
const ready = (columns = 40, rows = 6) => ({ kind: 'ready', version: 1, server_time_ms: 1790000000000, columns, rows, repaint: true, reason: 'attach' });
const snapshot = (extra = {}) => ({ kind: 'snapshot', version: 1, columns: 40, rows: 6,
  cursor: { column: 4, row: 2 }, alternate_screen: true, truncated: false,
  content: Buffer.from('\x1b[32mCodex fixture ✅\x1b[0m\nClaude fixture\n> prompt\n').toString('base64'), ...extra });

async function attach(page: Page, mode = 'manual', reject = false) {
  const sockets: WebSocketRoute[] = [], urls: string[] = [], sent: (string | Buffer)[] = [];
  let connects = 0;
  await page.route('**/snapshot-harness', route => route.fulfill({ contentType: 'text/html', body: '<html><body><div id="terminal"></div></body></html>' }));
  await page.route('**/terminal/connect', route => { connects++; return route.fulfill({ json: { generation: 7 } }); });
  await page.routeWebSocket(/\/terminal\/live/, ws => {
    urls.push(ws.url());
    if (reject && urls.length === 1) { ws.close({ code: 1008, reason: 'Unknown query parameter snapshots' }); return; }
    sockets.push(ws); ws.onMessage(data => sent.push(data));
  });
  await page.goto('/snapshot-harness');
  await page.evaluate(async mode => {
    // Vite serves the production modules directly; no mock terminal renderer.
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [{ Terminal }, { connectManualTerminal }, { terminalSink }, setup, { readTmuxScreen }] = await Promise.all([
      load('/node_modules/@xterm/xterm/lib/xterm.mjs'), load('/src/api/manualTerminalClient.ts'),
      load('/src/features/agents/terminal/terminalSink.ts'), load('/src/features/agents/terminal/terminalSetup.ts'),
      load('/src/features/agents/terminal/fixtures/tmuxVs16Screen.ts'),
      load('/node_modules/@xterm/xterm/css/xterm.css'),
    ]);
    const term = new Terminal({ ...setup.terminalOptions(), cols: 80, rows: 24 });
    setup.matchTmuxCharacterWidths(term); term.open(document.getElementById('terminal'));
    setup.guardObservedTerminalQueries(term); setup.guardUntrustedOutput(term);
    const sink = terminalSink(term), states: unknown[] = [], events: string[] = [], progress = { writes: 0 };
    const path = mode === 'supervisor' ? '/api/supervisors/fixture/terminal'
      : mode === 'attempt-watch' ? '/api/attempt-terminals/fixture/terminal'
      : '/api/manual-agents/fixture/terminal';
    const c = connectManualTerminal({ terminalId: 'fixture', allowControl: true, read: () => {},
      reset: async () => { events.push('reset'); await sink.reset(); },
      write: async (bytes: Uint8Array) => { events.push(new TextDecoder().decode(bytes)); await sink.write(bytes); progress.writes++; },
      state: (s: { grid?: { columns: number; rows: number }; controlling: boolean }) => {
        states.push(s); if (s.grid) term.resize(s.grid.columns, s.grid.rows);
        term.options.disableStdin = !s.controlling;
      },
    }, path, mode);
    term.onData((data: string) => c.sendInput(new TextEncoder().encode(data)));
    Object.assign(window, { harness: { term, c, states, events, progress, tmuxScreen: () => readTmuxScreen(term) } });
  }, mode);
  await expect.poll(() => sockets.length).toBe(1);
  return { ws: sockets[0]!, urls, sent, connects: () => connects };
}
async function screen(page: Page) {
  return page.evaluate(() => {
    const { term, states, events, progress } = (window as any).harness;
    const b = term.buffer.active;
    return { lines: Array.from({ length: term.rows }, (_, y) => b.getLine(b.baseY + y)?.translateToString(true)),
      x: b.cursorX, y: b.cursorY, type: b.type, cols: term.cols, rows: term.rows, state: states.at(-1), events, writes: progress.writes,
      green: b.getLine(0)?.getCell(0)?.getFgColor() };
  });
}

test('v1 snapshot precedes live output, restores alternate screen, SGR, Unicode and cursor', async ({ page }) => {
  const m = await attach(page);
  expect(new URL(m.urls[0]!).searchParams.get('snapshots')).toBe('true');
  m.ws.send(JSON.stringify(ready())); m.ws.send(JSON.stringify(snapshot()));
  m.ws.send(JSON.stringify(snapshot({ content: Buffer.from('duplicate\n').toString('base64') })));
  await expect.poll(async () => (await screen(page)).x).toBe(4);
  expect(await screen(page)).toMatchObject({ cols: 40, rows: 6, type: 'alternate', x: 4, y: 2, green: 2 });
  m.ws.send(Buffer.from('LIVE'));
  await expect.poll(async () => (await screen(page)).lines[2]).toBe('> prLIVE');
  expect((await screen(page)).lines.slice(0, 2)).toEqual(['Codex fixture ✅', 'Claude fixture']);
  // Duplicate, late and unknown frames never erase the live result.
  m.ws.send(JSON.stringify(snapshot())); m.ws.send(JSON.stringify({ kind: 'future', version: 1 }));
  m.ws.send(Buffer.from('!'));
  await expect.poll(async () => (await screen(page)).lines[2]).toBe('> prLIVE!');
  expect(m.sent).toEqual([]);
});

test('multiple ready frames order old output, reset, resized normal-screen capture and live bytes without resize echo', async ({ page }) => {
  const m = await attach(page);
  m.ws.send(JSON.stringify(ready())); m.ws.send(JSON.stringify(snapshot())); m.ws.send(Buffer.from('OLD'));
  m.ws.send(JSON.stringify({ ...ready(50, 8), reason: 'resize' }));
  m.ws.send(JSON.stringify(snapshot({ columns: 50, rows: 8, alternate_screen: false, content: Buffer.from('Claude repainted\nCodex repainted\n').toString('base64'), cursor: { column: 0, row: 3 } })));
  m.ws.send(Buffer.from('NEW'));
  await expect.poll(async () => (await screen(page)).lines[3]).toBe('NEW');
  const s = await screen(page);
  expect(s).toMatchObject({ cols: 50, rows: 8, type: 'normal', x: 3, y: 3 });
  expect(s.lines.slice(0, 2)).toEqual(['Claude repainted', 'Codex repainted']);
  expect(s.events.filter((e: string) => e === 'reset')).toHaveLength(2);
  expect(s.events.findIndex((e: string) => e === 'OLD')).toBeLessThan(s.events.lastIndexOf('reset'));
  expect(m.sent).toEqual([]);
});

for (const [label, extra] of Object.entries({
  geometry: { columns: 41 }, cursor: { cursor: { column: 40, row: 0 } },
  boolean: { alternate_screen: 'true' }, base64: { content: 'not base64!' },
  oversized: { content: Buffer.alloc(65537, 65).toString('base64') },
  rows: { content: Buffer.from('line\n'.repeat(7)).toString('base64') }, version: { version: 2 },
})) test(`invalid ${label} snapshot is ignored; live redraw still works`, async ({ page }) => {
  const m = await attach(page); m.ws.send(JSON.stringify(ready())); m.ws.send(JSON.stringify(snapshot(extra)));
  m.ws.send(Buffer.from('live redraw'));
  await expect.poll(async () => (await screen(page)).lines[0]).toBe('live redraw');
  expect((await screen(page)).state).toMatchObject({ connected: true, paused: false });
});

for (const reject of [false, true]) test(`legacy server attaches with${reject ? '' : 'out'} rejected capability query`, async ({ page }) => {
  const m = await attach(page, 'manual', reject);
  if (reject) {
    expect(m.urls).toHaveLength(2);
    const a = new URL(m.urls[0]!), b = new URL(m.urls[1]!);
    expect(b.searchParams.has('snapshots')).toBe(false);
    a.searchParams.delete('snapshots'); expect(a.toString()).toBe(b.toString());
  }
  m.ws.send(JSON.stringify({ kind: 'ready', server_time_ms: 1000 })); m.ws.send(Buffer.from('legacy output'));
  await expect.poll(async () => (await screen(page)).lines[0]).toBe('legacy output');
  m.ws.send(JSON.stringify({ kind: 'ready', server_time_ms: 2000 })); m.ws.send(Buffer.from('legacy repaint'));
  await expect.poll(async () => (await screen(page)).lines[0]).toBe('legacy repaint');
  expect(m.sent.map(v => JSON.parse(v as string))).toEqual([{ kind: 'resize', columns: 80, rows: 24 }]);
  expect(m.connects()).toBe(1);
});

test('read-only repaint accepts snapshots but never keyboard, Escape, resize or emulator replies', async ({ page }) => {
  const m = await attach(page, 'attempt-watch');
  expect(new URL(m.urls[0]!).searchParams.get('read_only')).toBe('true');
  m.ws.send(JSON.stringify(ready())); m.ws.send(JSON.stringify(snapshot()));
  m.ws.send(Buffer.from('\x1b[>c\x1b[?2026$p\x1b]10;?\x07'));
  await expect.poll(async () => (await screen(page)).state.connected).toBe(true);
  await page.evaluate(() => { const h = (window as any).harness; h.c.sendInput(Uint8Array.of(65)); h.c.sendEscape(); h.c.resize(90, 30); h.c.repaint(); });
  await expect.poll(() => m.sent.length).toBe(1);
  expect(m.sent).toEqual([JSON.stringify({ kind: 'repaint' })]);
  m.ws.send(JSON.stringify({ ...ready(), reason: 'repaint' })); m.ws.send(JSON.stringify(snapshot({ truncated: true })));
  await expect.poll(async () => (await screen(page)).lines[0]).toBe('Codex fixture ✅');
  expect((await screen(page)).state.controlling).toBe(false);
});

// A new relay can have an old producer: v1 ready still precedes a binary-only redraw.
test('v1 relay with legacy producer needs no snapshot to repaint', async ({ page }) => {
  const m = await attach(page);
  m.ws.send(JSON.stringify(ready())); m.ws.send(Buffer.from('legacy producer'));
  await expect.poll(async () => (await screen(page)).lines[0]).toBe('legacy producer');
  expect(await screen(page)).toMatchObject({ cols: 40, rows: 6 });
  expect(m.sent).toEqual([]);
});

test('canonical server README snapshot fixture paints its row and cursor', async ({ page }) => {
  const m = await attach(page);
  m.ws.send(JSON.stringify(ready(120, 40)));
  m.ws.send(JSON.stringify(snapshot({ columns: 120, rows: 40, cursor: { column: 4, row: 17 }, content: 'G1szMW1oZWxsbxtbbQo=' })));
  await expect.poll(async () => (await screen(page)).lines[0]).toBe('hello');
  expect(await screen(page)).toMatchObject({ x: 4, y: 17, type: 'alternate', green: 1 });
});

for (const [name, recording] of [['Claude', claude], ['Codex', codex]] as const) {
  test(`${name} recorded tmux rows survive snapshot attach and live redraw`, async ({ page }) => {
    const m = await attach(page, 'attempt-watch');
    const [columns, rows] = recording.grid;
    // Match the existing replay oracle: trailing blank cells (including NBSP)
    // are equivalent in capture-pane and xterm, while every visible cell must match.
    const expected = recording.reference.map(line => line.trimEnd());
    const captured = async () => (await screen(page)).lines.map((line: string) => line.trimEnd());
    m.ws.send(JSON.stringify(ready(columns, rows)));
    m.ws.send(JSON.stringify(snapshot({ columns, rows, cursor: { column: 0, row: 0 },
      content: Buffer.from(recording.reference.join('\n') + '\n').toString('base64') })));
    await expect.poll(captured).toEqual(expected);
    for (const chunk of recording.viewer) m.ws.send(Buffer.from(chunk, 'base64'));
    await expect.poll(async () => (await screen(page)).writes).toBe(1 + recording.viewer.length);
    await expect.poll(captured).toEqual(expected);
    // A full repaint must also recover a parser left inside an unfinished title.
    m.ws.send(Buffer.from('\x1b]0;cut title'));
    m.ws.send(JSON.stringify({ ...ready(columns, rows), reason: 'repaint' }));
    m.ws.send(JSON.stringify(snapshot({ columns, rows, alternate_screen: false,
      content: Buffer.from(recording.reference.join('\n') + '\n').toString('base64') })));
    for (const chunk of recording.viewer) m.ws.send(Buffer.from(chunk, 'base64'));
    await expect.poll(async () => (await screen(page)).writes).toBe(3 + 2 * recording.viewer.length);
    await expect.poll(async () => (await screen(page)).events.filter((e: string) => e === 'reset').length).toBe(2);
    await expect.poll(captured).toEqual(expected);
    expect(m.sent).toEqual([]);
  });
}

for (const mode of ['attempt-watch', 'supervisor'] as const) {
  for (const name of ['workerRows', 'rightEdgeWrap'] as const) {
    test(`${mode} patched tmux VS16 ${name}: live and redraw paint the same cells`, async ({ page }) => {
      const m = await attach(page, mode);
      const [columns, rows] = vs16.grid;
      const capture = vs16.captures[name];
      const cells = () => page.evaluate(() => {
        const { harness } = window as Window & { harness?: { tmuxScreen: () => ReturnType<typeof readTmuxScreen> } };
        return harness!.tmuxScreen();
      });

      m.ws.send(JSON.stringify(ready(columns, rows)));
      for (const chunk of capture.live) m.ws.send(Buffer.from(chunk, 'base64'));
      await expect.poll(async () => (await screen(page)).writes).toBe(capture.live.length);
      const live = await cells();
      expect(live).toEqual(expectedTmuxScreen(name));

      m.ws.send(JSON.stringify({ ...ready(columns, rows), reason: 'repaint' }));
      m.ws.send(Buffer.from(capture.redraw, 'base64'));
      await expect.poll(async () => (await screen(page)).writes).toBe(capture.live.length + 1);
      expect(await cells()).toEqual(live);
      expect(m.sent).toEqual([]);
    });
  }
}
