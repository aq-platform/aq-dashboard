import { Terminal } from '@xterm/xterm';
import { expect, it } from 'vitest';
import { terminalSink } from './terminalSink';

const row = (term: Terminal, y = 0) => term.buffer.active.getLine(y)?.translateToString(true);

it('renders a character whose UTF-8 bytes arrive one write at a time', async () => {
  const term = new Terminal({ cols: 40, rows: 4 });
  const sink = terminalSink(term);
  try {
    for (const byte of new TextEncoder().encode('a─b…c日d')) await sink.write(Uint8Array.of(byte));
    expect(row(term)).toBe('a─b…c日d');
  } finally { term.dispose(); }
});

it.each([
  ['an OSC title', '\x1b]0;✳ Claude Code'],
  ['a CSI', '\x1b[38;5;'],
  ['a DCS string', '\x1bP1$r'],
  ['a UTF-8 character', '\xe2\x94'],
])('a reset after output cut inside %s renders the next paint exactly', async (_name, cut) => {
  const term = new Terminal({ cols: 40, rows: 4 });
  const sink = terminalSink(term);
  try {
    await sink.write(Uint8Array.from(cut, c => c.charCodeAt(0)));
    await sink.reset();
    await sink.write(new TextEncoder().encode('Hello\r\nworld'));
    expect([row(term, 0), row(term, 1)]).toEqual(['Hello', 'world']);
  } finally { term.dispose(); }
});
