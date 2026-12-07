import { isRecord } from "./adapters/contract";
import type { TerminalGrid } from "./interactiveTerminalClient";

function dimension(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export function readyFrame(text: string) {
  const value: unknown = JSON.parse(text);
  const ready = isRecord(value) && value.kind === 'ready';
  if (!ready || !Number.isSafeInteger(value.server_time_ms)) {
    throw new Error('Invalid terminal response');
  }
  return value;
}

export function fixedGrid(frame: Record<string, unknown>): TerminalGrid | undefined {
  const { columns, rows } = frame;
  if (dimension(columns, 2, 500) && dimension(rows, 1, 300)) return { columns, rows };
}

export function rawChunks(bytes: Uint8Array) {
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 4096) chunks.push(bytes.slice(offset, offset + 4096));
  return chunks;
}

/** Invalid snapshots are optional paint hints: discard them and keep the live redraw. */
export function snapshotPaint(frame: Record<string, unknown>, grid: TerminalGrid | undefined): Uint8Array | undefined {
  if (frame.version !== 1 || !grid || frame.columns !== grid.columns || frame.rows !== grid.rows ||
      !isRecord(frame.cursor) || !dimension(frame.cursor.column, 0, grid.columns - 1) ||
      !dimension(frame.cursor.row, 0, grid.rows - 1) || typeof frame.alternate_screen !== 'boolean' ||
      typeof frame.truncated !== 'boolean' || typeof frame.content !== 'string' ||
      frame.content.length > 87384 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(frame.content)) return;
  try {
    const decoded = atob(frame.content);
    if (decoded.length > 65536 || btoa(decoded) !== frame.content) return;
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(decoded, c => c.charCodeAt(0)));
    if (text && !text.endsWith('\n')) return;
    const lines = text ? text.slice(0, -1).split('\n') : [];
    if (lines.length > grid.rows) return;
    const paint = (frame.alternate_screen ? '\x1b[?1049h' : '\x1b[?1049l') +
      lines.map((line, i) => `\x1b[${i + 1};1H\x1b[2K${line}`).join('') +
      `\x1b[0m\x1b[${frame.cursor.row + 1};${frame.cursor.column + 1}H`;
    return new TextEncoder().encode(paint);
  } catch { return; }
}
