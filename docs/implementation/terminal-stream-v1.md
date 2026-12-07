# Negotiated terminal snapshots

[Follow-up verification](evidence/terminal-stream-v1/follow-up.md) records the
queued-ready input fix, 24 passing browser protocol tests (including real HTTP
400 fallback), and three passing production-page checks on the provided main.

Implemented against aq-server PR #466, revision `95830afbc`,
[terminal stream v1](https://github.com/aq-platform/aq-server/blob/95830afbc/protocol/terminal-stream/v1/README.md).

The manual/host-shell/attempt/supervisor WebSocket client opts into
`snapshots=true`. A close before the first ready retries once without that
parameter, preserving client ID, generation, read-only policy and the existing
bounded startup retries. It does not repeat the connect mutation or replay input.
An established connection still freezes on loss and requires explicit reconnect.

Every ready resets in the same queue as output. V1 geometry is authoritative,
including manual panes and finite-input read-only repaint viewers: local fitting,
resize events and control-ready effects do not resize those streams. Legacy
manual panes retain fitting and send the initial resize only once per attachment.
Snapshot validation checks version, announced dimensions, cursor bounds, boolean
flags, canonical padded base64, UTF-8, the 65,536-byte decoded cap and visible row
count. Invalid, duplicate and late snapshots are ignored; binary redraw continues.
Painting restores the screen, positions each captured row, resets SGR and restores
the cursor before subsequent live bytes. Unknown text kinds are ignored.

## Verification (2026-12-07)

All commands ran from `/aq/work`. Build/test output is under `/tmp`.

| Command | Final outcome |
| --- | --- |
| `pnpm install --frozen-lockfile --store-dir /tmp/aq-pnpm-store` | Passed; lockfile unchanged. |
| `pnpm typecheck` | Passed. |
| `pnpm exec tsc -p tsconfig.test.json` | Passed, including test sources. |
| `pnpm exec vitest run src/api/manualTerminalClient.test.ts src/api/nativeTerminalClient.test.ts src/features/agents/InteractiveTerminal.fit.test.tsx src/features/agents/terminal/terminalReplay.test.tsx` | Passed: 54 tests in 4 files. jsdom reports its existing canvas-not-implemented messages. |
| `XDG_CACHE_HOME=/tmp/aq-cache pnpm exec playwright test tests/terminal-snapshots.spec.ts --output=/tmp/aq-snapshot-results --workers=2` | Passed: 16 Chromium tests. |
| `pnpm exec vite build --outDir /tmp/aq-snapshot-dist` | Passed; existing large-chunk warning. |
| `node scripts/check-bundle.mjs /tmp/aq-snapshot-dist` | Passed: no mock code or fixtures in production bundle. |
| `pnpm exec vite preview --outDir /tmp/aq-snapshot-dist --host 127.0.0.1 --port 4260 --strictPort` | Served the production bundle for the workspace checks. |
| `WORKSPACE_PREVIEW_URL=http://127.0.0.1:4260 XDG_CACHE_HOME=/tmp/aq-cache pnpm exec playwright test --config playwright.workspace.config.ts tests/workspace/agents-workspace.spec.ts --grep 'v1 manual\|four live panes\|tablet and phone switches' --output=/tmp/aq-snapshot-workspace` | Passed: 3 Chromium tests. |
| `node scripts/bundle-manifest.mjs /tmp/aq-snapshot-dist` | Unavailable: `git rev-parse HEAD` fails because the sandbox has no Git repository. No provenance was fabricated. |

The protocol suite covers legacy ready/binary peers, a simulated rejected
capability query, v1 relays without producer snapshots, the exact README snapshot,
unknown text kinds, repeated ready/reset/geometry changes, snapshot-before-live
ordering, duplicates/late snapshots, malformed/oversized data, SGR, Unicode,
alternate/normal screens, cursor placement and read-only repaint/input boundaries.
The rejection is simulated with a close before ready; an actual HTTP 400 upgrade
rejection against an old server was not run.

Existing real Claude Code and Codex recordings in
`src/features/agents/terminal/fixtures` are replayed through Chromium's actual
xterm parser after snapshot paint and after a repaint cut inside an OSC title.
Their visible rows match the saved tmux captures. Trailing blank cells are
normalized with `trimEnd`, matching the repository's existing replay oracle.
The tests await completion of every recorded output write before comparison.

The production workspace checks exercise the actual React terminal page with
labelled Claude/Codex fixtures. They verify server grids across ready frames and
viewport changes, no resize echo, no reconnect during layout changes, isolated
keyboard input in four legacy panes, and phone exits/reflow. They include 1440px,
900px, 390px and 320px viewports. Protocol peers are deterministic fixtures, not a
live deployment or an execution of old dashboard binaries against a new server.

## Evidence and visual subset

[Protocol test output](evidence/terminal-stream-v1/browser.txt) and
[production-page test output](evidence/terminal-stream-v1/workspace.txt) are retained.
The reviewed [desktop](evidence/terminal-stream-v1/snapshot-desktop.png) and
[phone](evidence/terminal-stream-v1/snapshot-phone.png) captures show the production
bundle served from `/tmp/aq-snapshot-dist`; reviewer: implementation agent.
References: `08-agents-focus-desktop.png`, `11-agent-mobile-v2.png`, with the
roster/grid updates in product spec §6. Delivered subset: snapshot rendering inside
the existing Agents terminal composition, readable text, internal horizontal
panning and phone controls. The fixture page retains its existing compact
roster/grid shell and labelled unavailable quota. Full-page visual acceptance and
live provider sessions are not claimed.

Early checks failed on the synchronous legacy-ready assertion, an initial resize
deduplication mistake, and the control-ready resize path. These were corrected;
the final targeted checks above pass. The first recorded browser comparisons also
required the same trailing-blank normalization as the existing replay oracle.
Chromium initially could not launch because shared libraries were absent.
`pnpm exec playwright install-deps chromium` failed on sandbox UID restrictions;
APT with `APT::Sandbox::User=root` installed the necessary libraries, although
fontconfig package configuration reported errors. Chromium subsequently launched
and completed all checks. No live server/worker rollout, real provider call,
commit, push or deployment was performed. The runner retains these source and
evidence changes.
