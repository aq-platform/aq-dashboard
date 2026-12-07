import type { IDisposable, ITerminalOptions, ITheme, IUnicodeVersionProvider, Terminal } from "@xterm/xterm";
import { Unicode11Addon } from "@xterm/addon-unicode11";

/**
 * What every dashboard terminal looks like: the desktop terminal and the phone
 * terminal render the same tmux bytes with this one theme, so a colour on a
 * phone is the colour on a desktop. The sixteen ANSI colours are xterm.js's
 * own defaults, written out so the palette is a contract rather than whatever
 * the library ships next. xterm.css paints `.xterm-viewport` #000 whatever
 * the theme says, so each host also sets `[&_.xterm-viewport]:bg-[#0d1117]!`.
 */
export const TERMINAL_BACKGROUND = "#0d1117";

export const TERMINAL_THEME: ITheme = {
  background: TERMINAL_BACKGROUND,
  foreground: "#d1d5db",
  cursor: "#e5e7eb",
  selectionBackground: "#6366f14d",
  black: "#2e3436",
  red: "#cc0000",
  green: "#4e9a06",
  yellow: "#c4a000",
  blue: "#3465a4",
  magenta: "#75507b",
  cyan: "#06989a",
  white: "#d3d7cf",
  brightBlack: "#555753",
  brightRed: "#ef2929",
  brightGreen: "#8ae234",
  brightYellow: "#fce94f",
  brightBlue: "#729fcf",
  brightMagenta: "#ad7fa8",
  brightCyan: "#34e2e2",
  brightWhite: "#eeeeec",
};

export const TERMINAL_FONT_FAMILY = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';
export const TERMINAL_LINE_HEIGHT = 1.2;
/** The host shell's fixed font size, used by every terminal. */
export const TERMINAL_FONT_SIZE = 14;
/** Preserve the host shell's existing scrollback limit. */
export const TERMINAL_SCROLLBACK = 2000;

/**
 * The xterm options every dashboard terminal is built from. One factory, so the
 * host shell page's remote shell, an agent or session window's terminal and the
 * phone's are the same terminal: the same font, line height, palette,
 * scrollback and input policy.
 */
export function terminalOptions(fontSize: number = TERMINAL_FONT_SIZE): ITerminalOptions {
  return {
    fontFamily: TERMINAL_FONT_FAMILY,
    fontSize,
    lineHeight: TERMINAL_LINE_HEIGHT,
    cursorBlink: true,
    scrollback: TERMINAL_SCROLLBACK,
    // Input is enabled only after the attach is ready.
    disableStdin: true,
    // Registering the tmux width provider uses xterm's proposed Unicode API.
    allowProposedApi: true,
    logLevel: "off",
    theme: TERMINAL_THEME,
  };
}

/**
 * The qualified tmux 3.4 build (aq-worker PR #185) allocates two cells to ⚠️
 * on live output and redraw. Let xterm widen the grapheme when VS16 arrives
 * so subsequent text starts in the tmux column. Bare ⚠ still takes one cell.
 */
export function matchTmuxCharacterWidths(terminal: Terminal): void {
  const unicode = terminal.unicode;
  const version = "11-tmux";
  // xterm 6 packs the join flag into bit 0 and the cell width into bits 1–2.
  const joinPrevious = 1;
  const wide = 2 << 1;
  const register = (base: IUnicodeVersionProvider) => {
    unicode.register({
      version,
      wcwidth: codepoint => base.wcwidth(codepoint),
      charProperties(codepoint, preceding) {
        const properties = base.charProperties(codepoint, preceding);
        return codepoint === 0xfe0f && (properties & joinPrevious) !== 0
          ? wide | joinPrevious
          : properties;
      },
    });
  };
  // The pinned Unicode11Addon only calls unicode.register during activation.
  new Unicode11Addon().activate({ unicode: { register } } as Terminal);
  unicode.activeVersion = version;
}

/**
 * Terminal output is untrusted. Keep manual copy/paste, but never let escape
 * sequences access the clipboard (OSC 52) or activate remote hyperlinks (OSC 8).
 */
export function guardUntrustedOutput(terminal: Terminal): IDisposable[] {
  return [
    terminal.parser.registerOscHandler(52, () => true),
    terminal.parser.registerOscHandler(8, () => true),
  ];
}

/** The upstream tmux owns the application TTY and already answers its device
 * queries. A Watch renderer must not turn those queries into operator input, and
 * neither may a live attempt viewer: the worker's tmux client asks `CSI > c` and
 * `CSI > q` on every attach, and an answer would be typed into the agent.
 * Claude asks DECRQM (`CSI ? 2026 $ p`); Codex asks OSC 10/11 colours. */
export function guardObservedTerminalQueries(terminal: Terminal): IDisposable[] {
  const colourQuery = (data: string) => data.split(';').includes('?');
  return [
    terminal.parser.registerCsiHandler({ final: 'c' }, () => true),
    terminal.parser.registerCsiHandler({ prefix: '>', final: 'c' }, () => true),
    terminal.parser.registerCsiHandler({ prefix: '=', final: 'c' }, () => true),
    terminal.parser.registerCsiHandler({ final: 'n' }, () => true),
    terminal.parser.registerCsiHandler({ prefix: '?', final: 'n' }, () => true),
    terminal.parser.registerCsiHandler({ prefix: '>', final: 'q' }, () => true),
    terminal.parser.registerCsiHandler({ intermediates: '$', final: 'p' }, () => true),
    terminal.parser.registerCsiHandler({ prefix: '?', intermediates: '$', final: 'p' }, () => true),
    terminal.parser.registerDcsHandler({ intermediates: '$', final: 'q' }, () => true),
    // Setting a colour still applies; only the `?` report request is dropped.
    ...[10, 11, 12].map(code => terminal.parser.registerOscHandler(code, colourQuery)),
  ];
}

const MOUSE_MODES = new Set([9, 1000, 1002, 1003, 1005, 1006, 1015, 1016]);

export function guardObservedMouse(terminal: Terminal): IDisposable {
  // Mixed DECSET packets still reach xterm so their other modes take effect.
  // The input filter also covers reports if one of those packets enables mouse.
  return terminal.parser.registerCsiHandler({ prefix: '?', final: 'h' },
    params => params.every(mode => typeof mode === 'number' && MOUSE_MODES.has(mode)));
}

export function isObservedMouseReport(data: string): boolean {
  return /\x1b\[(?:<\d+;\d+;\d+[Mm]|M[\s\S]{3}|\d+;\d+;\d+M)/.test(data);
}

/** Focus notifications describe the local viewer, not operator keystrokes.
 * Upstream tmux already owns application focus. Ordinary Escape is untouched. */
export function isObservedFocusReport(data: string): boolean {
  return data === '\x1b[I' || data === '\x1b[O';
}

/** Phone text-size bounds (spec §6): never below the 14px readable default. */
export const TERMINAL_FONT_SIZE_MIN = TERMINAL_FONT_SIZE;
export const TERMINAL_FONT_SIZE_MAX = 20;
export const TERMINAL_FONT_SIZE_STEP = 2;
export function clampTerminalFontSize(size: number): number {
  return Math.max(TERMINAL_FONT_SIZE_MIN, Math.min(TERMINAL_FONT_SIZE_MAX, size));
}

const CTRL_SYMBOLS: Record<string, number> = { '@': 0, ' ': 0, '2': 0, '[': 0x1b, '3': 0x1b, '\\': 0x1c, '4': 0x1c, ']': 0x1d, '5': 0x1d, '^': 0x1e, '6': 0x1e, '_': 0x1f, '-': 0x1f, '7': 0x1f, '/': 0x1f, '?': 0x7f, '8': 0x7f };
const CTRL_ARROWS: Record<string, string> = { '\x1b[A': '\x1b[1;5A', '\x1b[B': '\x1b[1;5B', '\x1b[C': '\x1b[1;5C', '\x1b[D': '\x1b[1;5D', '\x1bOA': '\x1b[1;5A', '\x1bOB': '\x1b[1;5B', '\x1bOC': '\x1b[1;5C', '\x1bOD': '\x1b[1;5D' };

/** Apply a sticky on-screen Ctrl modifier to the next key's data, as xterm
 * would encode the chord: letters and the C0 symbols become control codes and
 * arrows gain the xterm Ctrl parameter. Anything else passes through unchanged. */
export function withControlModifier(data: string): string {
  if (CTRL_ARROWS[data]) return CTRL_ARROWS[data];
  if (data.length !== 1) return data;
  const code = data.charCodeAt(0);
  if (/[A-Za-z]/.test(data)) return String.fromCharCode(code & 0x1f);
  const symbol = CTRL_SYMBOLS[data];
  return symbol === undefined ? data : String.fromCharCode(symbol);
}
