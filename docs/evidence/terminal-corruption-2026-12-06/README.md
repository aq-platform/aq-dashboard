# Task terminal corruption (Claude and Codex attempts), 2026-12-06

Owner report: the dashboard showed corrupted text in the terminals of both Claude and Codex
attempts. This records the reproduction, the root causes, the fix in this repository, and the
work that belongs to aq-server and aq-worker.

## Recordings

The recordings come from the real harnesses installed in the agent sandbox: Claude Code
2.1.318 and codex-cli 0.166.0. Each ran with a throwaway configuration and no credentials,
so its requests fail with 401, and that failure is rendered as part of the session.
`record.py` runs a harness inside tmux the way `aq-session-host` does, using the arguments
recovered from the strings in the shipped binaries:

- server: `tmux -u -f /dev/null new-session -d -s aq -x C -y R`, with `status off` and `remain-on-exit on`
- PTY viewer: `tmux -u -T RGB attach-session -E -f read-only,ignore-size`, on a PTY sized from
  `#{pane_width}|#{pane_height}` (`TERM=xterm-256color`, `COLORTERM=truecolor`)

`record.py` captures three things:

- the bytes the viewer reads (what the live attempt attach delivers)
- the pane's own output (`pipe-pane`, what the Watch tail carries)
- tmux's own screen (`capture-pane -p`), used as the reference

`fixture.py` writes them as
`src/features/agents/terminal/fixtures/{claude,codex}-attempt.json`. The local tmux is
3.3a; the worker runs 3.4.

## Paths

- **Live attempt attach.** `GET /api/v1/terminals/{id}` returns `input_enabled: false`
  for the real attempts recorded on 2026-11-29 (`nativeTerminalClient.test.ts`). Those
  attempts open `/api/attempt-terminals/{attempt}/terminal/live` in mode `attempt`. This is
  the path the owner sees.
- **Watch tail.** Used by attempts with finite input, central sessions, and the finite
  stream that runs before a repaint.

## Root causes

1. **Size mismatch on the live attach (main cause).** The worker's viewer is a read-only
   tmux client with `ignore-size` on a PTY of the agent pane's size, and the `ready`
   frame names that grid. The dashboard ignored that grid for attempts. It sized xterm to
   its own pane (minimum 80 columns) and asked the server to resize. Every byte the viewer
   sends uses absolute cursor addressing for the agent's grid. In a smaller xterm, lines
   wrap and overwrite each other.
   - Replaying the viewer recording at its 100×30 grid matches tmux exactly.
   - At 80×24, 28 of 30 Claude rows and 24 of 30 Codex rows differ.
   - Screenshots from real Chromium, using the dashboard's xterm setup: `*-before.png`
     (80×24) and `*-after.png` (ready grid). The cell text is in `browser-snapshot.json`.
2. **Device-query answers typed into the agent.** On every attach the viewer sends
   `CSI > c` and `CSI > q` (the first bytes of both recordings). xterm.js answers
   `ESC[>0;276;0c`. The attempt path had no query guards, so `onData` forwarded that answer
   as WebSocket input to the agent. Real Chromium records the answer for both "before" runs.
   On the observed path, guards were missing for queries the harnesses send:
   - DECRQM `CSI ? 2026 $ p` (Claude)
   - OSC 10/11 colour queries (Codex)
   - DECRQSS
3. **`Terminal.reset()` keeps the escape-sequence parser state (xterm 6.0.0).** This
   affects a repaint or reconnect, a Watch gap, and the switch from the finite stream to
   the viewer: whenever output is cut mid-sequence and then followed by a reset.
   - Cut inside an OSC: the next paint is swallowed. In a jsdom probe, `Hello after reset`
     rendered nothing.
   - Cut inside a CSI: the paint's first letter becomes the final byte (`H`, a cursor move).
4. **Mid-stream Watch replay.** Every tail has `initial_incomplete: true`, and frames start
   at arbitrary byte offsets. A replay window, or the frame after a gap, began inside an
   escape sequence or a UTF-8 character. It printed debris (`38;5;245m`, `�`). In Claude's
   incremental Ink output the debris stays on screen. Codex wraps its redraws in
   synchronized updates (658 `?2026h` in the recording), so the debris persists only when
   the agent goes idle.
5. **UTF-8 split across writes (xterm 6.0.0).** Writing `…` (E2 80 A6) one byte at a time
   renders nothing. The dashboard already decodes across chunks; this behaviour is now
   tested on every path.

These were checked and are not causes:

- Character widths. xterm's Unicode 11 widths agree with tmux 3.3a for all recorded text,
  including `✅ ⚠️ 日本語 🚀 ✨`.
- Harness redraw after a pane resize. Both harnesses re-render cleanly in tmux.
- Duplicated Watch frames on reconnect. The adapter requires `sequence > after`, and a
  reconnect continues the same stream.

## Fix (this repository)

- `InteractiveTerminal.tsx`: a live attempt attach renders the grid of its latest `ready`
  frame. It never fits the pane or sends `resize`; a narrower pane pans horizontally. It
  also uses the observed-output guards: the viewer's queries are not answered, mouse
  reports are not sent, and the wheel stays in the viewer.
- `terminal/terminalSetup.ts`: adds query guards for `CSI > q`, DECRQM, DECRQSS and
  OSC 10/11/12 `?`. Setting a colour still works.
- `terminal/terminalSink.ts`: one write path for all terminals. It decodes UTF-8 as a
  stream and writes CAN (`\x18`) before `Terminal.reset()`.
- `api/interactiveTerminalClient.ts`, `api/interactiveTerminalProtocol.ts`: restart the
  screen at every discontinuity, and drop bytes until `streamBoundary` (the first ESC, or
  the byte after the first line feed).
- `api/nativeTerminalClient.ts`: the finite stream's reset is awaited, so frames are
  written only after it completes.

## Follow-ups for aq-server and aq-worker

1. **The live attempt `ready` frame is the grid contract.**
   `{kind: "ready", server_time_ms, columns, rows}` must be exactly the viewer PTY's size.
   Any later change requires a new `ready` frame followed by a full repaint, for example
   after a `resize-window`, a pane resize by a controller, or a re-attach. The dashboard
   now follows only `ready`.
2. **Attempt `{kind: "resize"}` over the live WebSocket.** The dashboard no longer sends
   it for attempts. If viewer-driven resizing is wanted, the server has to do all three:
   - `resize-window` on the pane
   - TIOCSWINSZ on the viewer PTY
   - a new `ready` frame

   Otherwise, ignore the message for `attempt` and `attempt-watch`.
3. **Live attempt input filter (defence in depth for older dashboards).** Do not deliver
   terminal replies to the agent:
   - `CSI ? … c`, `CSI > … c`
   - `CSI … R`
   - `CSI ? … $ y`
   - `DCS … $ r … ST`
   - `OSC 1x ; rgb:… ST`
   - `CSI I` / `CSI O`
4. **Watch tail start state.** A resident replay cannot reproduce the screen of an
   incremental (cursor-relative) TUI. At Watch start and after a gap, provide a snapshot:
   - `capture-pane -e -p -N`, cursor `#{cursor_x},#{cursor_y}`, alternate-screen flag
     and grid, tagged with the sequence it precedes
   - or start resident windows at a frame that begins at an escape-sequence boundary

   The worker already runs `capture-pane -p` for its terminal viewport.
5. **tmux 3.4 widths.** Check the worker's tmux 3.4 against xterm's Unicode 11 widths for
   emoji followed by VS16 (`⚠️`). That could not be built here.
6. **Supervisor panes.** These also take a fixed grid from `ready`, and a controlling owner
   still fits the pane and sends `resize`. Confirm the supervisor endpoint re-sends `ready`
   after a resize; otherwise apply the same rule.

## Not done here

The live check of running attempts in a deployed dashboard was not done, because no AQ
daemon is reachable from this sandbox. The browser evidence is a replay of the real
recordings, using the dashboard's own terminal setup in headless Chromium.
