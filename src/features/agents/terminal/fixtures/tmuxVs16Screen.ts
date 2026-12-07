import type { Terminal } from '@xterm/xterm';
import recording from './tmux-vs16.json' with { type: 'json' };

type Cell = [text: string, width: number];

export function readTmuxScreen(term: Terminal) {
  const buffer = term.buffer.active;
  const styled: [row: number, column: number, fg: number, bold: boolean][] = [];
  const cells = Array.from({ length: term.rows }, (_, row) => {
    const line = buffer.getLine(buffer.baseY + row)!;
    return Array.from({ length: term.cols }, (_, column): Cell => {
      const cell = line.getCell(column)!;
      const text = cell.getChars();
      const width = cell.getWidth();
      if (text && (!cell.isFgDefault() || cell.isBold())) {
        styled.push([row, column, cell.getFgColor(), !!cell.isBold()]);
      }
      return [text || (width === 0 ? '' : ' '), width];
    });
  });
  return { cells, styled, cursor: [buffer.cursorX, buffer.cursorY] };
}

export function expectedTmuxScreen(name: keyof typeof recording.captures) {
  const { lines, cursor } = recording.captures[name];
  const cells = lines.map(line => {
    const row: Cell[] = [];
    // The only wide characters in these capture-pane rows are ⚠️ and ✅.
    for (const text of line.match(/⚠️|./gu) ?? []) {
      if (text === '⚠️' || text === '✅') row.push([text, 2], ['', 0]);
      else row.push([text, 1]);
    }
    while (row.length < recording.grid[0]!) row.push([' ', 1]);
    return row;
  });
  const styled = name === 'rightEdgeWrap' ? [[0, 28, 3, true], [1, 0, 3, true]] : [];
  return { cells, styled, cursor };
}
