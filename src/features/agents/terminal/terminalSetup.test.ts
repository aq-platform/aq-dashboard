import { Terminal } from '@xterm/xterm';
import { expect, it } from 'vitest';
import { clampTerminalFontSize, guardObservedMouse, guardObservedTerminalQueries, isObservedFocusReport, isObservedMouseReport, withControlModifier } from './terminalSetup';
it('renders watched bytes without duplicating upstream DA/DSR replies and preserves user input', async () => {
  const term = new Terminal({ cols: 80, rows: 24 });
  const data: string[] = []; const input = term.onData(value => { if (!isObservedFocusReport(value)) data.push(value); });
  const guards = guardObservedTerminalQueries(term);
  try {
    await new Promise<void>(resolve => term.write('\x1b[c\x1b[>c\x1b[=c\x1b[5n\x1b[6n\x1b[?6n\x1b[32mLive terminal\x1b[0m', resolve));
    expect(data).toEqual([]);
    expect(term.buffer.active.getLine(0)?.translateToString(true)).toBe('Live terminal');
    term.input('hello\r', true);
    term.input('\x1b[I'); term.input('\x1b[O'); term.input('\x1b', true);
    expect(data).toEqual(['hello\r', '\x1b']);
  } finally { guards.forEach(g => g.dispose()); input.dispose(); term.dispose(); }
});
it('encodes the sticky Ctrl modifier like an xterm chord', () => {
  expect(withControlModifier('c')).toBe('\x03');
  expect(withControlModifier('C')).toBe('\x03');
  expect(withControlModifier('[')).toBe('\x1b');
  expect(withControlModifier(' ')).toBe('\x00');
  expect(withControlModifier('?')).toBe('\x7f');
  expect(withControlModifier('\x1b[A')).toBe('\x1b[1;5A');
  expect(withControlModifier('\x1bOD')).toBe('\x1b[1;5D');
  expect(withControlModifier('\r')).toBe('\r');
  expect(withControlModifier('ab')).toBe('ab');
  expect(withControlModifier('é')).toBe('é');
});
it('bounds the text size between the readable minimum and 20px', () => {
  expect(clampTerminalFontSize(10)).toBe(14);
  expect(clampTerminalFontSize(16)).toBe(16);
  expect(clampTerminalFontSize(26)).toBe(20);
});

it('ignores task mouse modes and preserves other terminal modes and keyboard sequences', async () => {
  const term = new Terminal();
  const mouse = guardObservedMouse(term);
  try {
    await new Promise<void>(resolve => term.write('\x1b[?1003;1006h\x1b[?1049h', resolve));
    expect(term.modes.mouseTrackingMode).toBe('none');
    expect(term.buffer.active.type).toBe('alternate');
    expect(isObservedMouseReport('\x1b[<43;37;5M')).toBe(true);
    expect(isObservedMouseReport('\x1b[<0;20;4m')).toBe(true);
    expect(isObservedMouseReport('\x1b[MABC')).toBe(true);
    expect(isObservedMouseReport('\x1b[1;5D')).toBe(false);
  } finally { mouse.dispose(); term.dispose(); }
});

it('answers none of the queries a tmux viewer client or the harnesses send, and still applies colour settings', async () => {
  const term = new Terminal({ cols: 80, rows: 24 });
  const data: string[] = []; const input = term.onData(value => data.push(value));
  const guards = guardObservedTerminalQueries(term);
  try {
    // tmux attach: CSI > c, CSI > q; Claude: DECRQM; Codex: OSC 10/11; DECRQSS.
    await new Promise<void>(resolve => term.write('\x1b[>c\x1b[>q\x1b[?2026$p\x1b[4$p\x1bP$qm\x1b\\\x1b]10;?\x1b\\\x1b]11;?\x07\x1b]10;#ffffff\x07Agent', resolve));
    expect(data).toEqual([]);
    expect(term.buffer.active.getLine(0)?.translateToString(true)).toBe('Agent');
  } finally { guards.forEach(g => g.dispose()); input.dispose(); term.dispose(); }
});
