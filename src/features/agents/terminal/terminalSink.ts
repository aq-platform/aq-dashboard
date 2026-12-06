import type { Terminal } from '@xterm/xterm';

/** CAN: ends whatever escape sequence or OSC/DCS string the parser is inside of. */
const CANCEL = '\x18';

/** How every dashboard terminal feeds a byte stream to xterm.
 *
 * - UTF-8 is decoded across chunk boundaries here: xterm 6.0.0 drops a character whose
 *   bytes arrive in separate writes (`…`, E2 80 A6, written a byte at a time renders nothing).
 * - A reset first cancels the sequence the old stream was cut inside. `Terminal.reset()` (RIS)
 *   clears the screen but keeps the parser's state, so a cut OSC title swallows the fresh paint
 *   and a cut CSI turns the paint's first letter into a cursor move.
 *
 * Both return once xterm has parsed the bytes, so callers order later writes after them. */
export function terminalSink(term: Pick<Terminal, 'write' | 'reset'>) {
  let decoder = new TextDecoder();
  return {
    write: (bytes: Uint8Array) => new Promise<void>(resolve => term.write(decoder.decode(bytes, { stream: true }), resolve)),
    reset: () => new Promise<void>(resolve => {
      decoder = new TextDecoder();
      term.write(CANCEL, () => { term.reset(); resolve(); });
    }),
  };
}
