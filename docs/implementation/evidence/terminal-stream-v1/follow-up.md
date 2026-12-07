# Snapshot attachment follow-up (2026-12-07)

Baseline: provided main `9b1c7dfe153c44690ea0b0916262dd69e51cefbd`.
That tree already contains snapshot negotiation, validation, ordered painting,
legacy fallback and the original 16 browser tests. This change fixes the remaining
queued-ready input race: completing an older reset no longer enables keyboard,
Escape, resize or repaint while a newer ready is waiting for its reset. Each
ready still renders its own geometry and output in order.

Eight added browser cases cover invalid UTF-8, noncanonical base64 padding,
unterminated captures, queued resets for manual legacy, attempt legacy and manual
v1 streams, an attached viewer crossing legacy/v1 producer transitions, and an
actual HTTP 400 upgrade rejection followed by a successful legacy WebSocket.
The HTTP fixture asserts the same client, generation and dimensions, one connect
mutation, and exactly two upgrade requests. Its local-network permission applies
only to that test's browser context.

## Commands and outcomes

Commands below ran in `/aq/work`; build output, browser downloads and caches were
kept under `/tmp`. Installed dependencies were a real directory and were removed
before delivery; no root `node_modules` symlink is retained.

- `pnpm install --frozen-lockfile --store-dir /tmp/aq-pnpm-store`: passed.
- `pnpm exec tsc -p tsconfig.app.json --incremental --tsBuildInfoFile /tmp/aq-app.tsbuildinfo`: passed.
- `pnpm exec tsc -p tsconfig.test.json --incremental --tsBuildInfoFile /tmp/aq-test.tsbuildinfo`: passed.
- `pnpm exec tsc -p tsconfig.node.json --incremental --tsBuildInfoFile /tmp/aq-node.tsbuildinfo`: passed, including browser test sources.
- `pnpm exec vitest run src/api/manualTerminalClient.test.ts src/api/nativeTerminalClient.test.ts src/features/agents/InteractiveTerminal.fit.test.tsx src/features/agents/terminal/terminalReplay.test.tsx`: passed, 54 tests in four files; existing jsdom canvas notices.
- `pnpm exec vite build --outDir /tmp/aq-snapshot-dist`: passed, existing large-chunk warning.
- `node scripts/check-bundle.mjs /tmp/aq-snapshot-dist`: passed, no mock code or fixtures.
- `pnpm exec vite preview --outDir /tmp/aq-snapshot-dist --host 127.0.0.1 --port 4260 --strictPort`: served the built production page for the workspace checks.

Browser runtime prefix (used verbatim on each browser test command):

```sh
LD_LIBRARY_PATH=/tmp/aq-browser-libs/usr/lib/x86_64-linux-gnu:/tmp/aq-browser-libs/lib/x86_64-linux-gnu FONTCONFIG_FILE=/tmp/aq-fonts.conf XDG_CACHE_HOME=/tmp/aq-cache
```

With that prefix:

- `pnpm exec playwright test tests/terminal-snapshots.spec.ts --output=/tmp/aq-snapshot-results --workers=2`: passed, 24 tests. [Output](browser-follow-up.txt).
- `WORKSPACE_PREVIEW_URL=http://127.0.0.1:4260` plus that prefix and `pnpm exec playwright test --config playwright.workspace.config.ts tests/workspace/agents-workspace.spec.ts --grep 'v1 manual|four live panes|tablet and phone switches' --output=/tmp/aq-snapshot-workspace`: passed, three tests. [Output](workspace-follow-up.txt).

The protocol checks use actual Chromium xterm parsing and the existing Codex and
Claude tmux recordings, comparing every visible row after snapshot and live
redraw. The page checks exercise legacy keyboard isolation, server geometry,
ready/resize feedback prevention, and phone/tablet layout changes without socket
replacement. Upgrade ordering is simulated with protocol peers; deployed old
browser binaries, live providers and a real server/worker rollout were not run.
No page composition or styling changed, and no new visual acceptance is claimed.
No commit, push, deployment or unrelated task work was performed. The runner
retains these source changes and verification evidence.

## Sandbox setup and earlier failures

`XDG_CACHE_HOME=/tmp/aq-cache pnpm exec playwright install chromium` passed.
An early browser run overlapped installation and failed to launch Chromium
(`ETXTBSY`, then missing libraries). `pnpm exec playwright install-deps chromium`
failed on UID/setgroups restrictions; `pnpm exec playwright install-deps --dry-run chromium`
also failed before package lists existed. `apt-get -o APT::Sandbox::User=root update`
passed. APT install first failed because `/tmp/aq-apt-archives/partial` did not
exist; after creating it, dependencies downloaded but systemd package
configuration failed under sandbox permission restrictions. The downloaded
packages were extracted with `dpkg-deb -x` into `/tmp/aq-browser-libs`; their
libraries and fonts were used through the prefix above and a fontconfig file
pointing to `/tmp/aq-browser-libs/usr/share/fonts` with cache `/tmp/aq-font-cache`.

The first runnable browser suite passed 23 cases and failed only the HTTP test:
Chromium blocked local network access before any upgrade. Granting that test's
context local-network permission exposed a test-harness polling race (the first
state had not arrived); optional access while polling fixed the assertion.
The final browser result supersedes the earlier document's limitation that only
a routed close, rather than a real HTTP upgrade rejection, had been exercised.
