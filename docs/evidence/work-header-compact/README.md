# Work header density

Reference: `docs/design/02-work-explorer-v3.png` and product design §4. Delivered subset: the Work header and spacing above dependency tracks. Shared shell, navigation defaults, chart behavior and task actions are preserved. Full-page design acceptance is outside this change.

Playwright captured these viewport screenshots against the Vite mock server, using explicitly labelled deterministic fixtures. Before captures were taken from the untouched supplied workspace; after captures show this change. Both sets were visually reviewed for readable controls, clipping and page overflow.

| Viewport | Before | After | Chart top before → after |
| --- | --- | --- | --- |
| 1440×900 | [Before](before-1440.png) | [After](after-1440.png) | 275.6px → 211.8px |
| 390×900 | [Before](before-390.png) | [After](after-390.png) | 505.0px → 436.2px |

The desktop title, view switch, search, Label progress, Create task and supervisor action share a row. Phone view and Label progress share a row, with full-width search below. At 320px, controls wrap naturally and keep their touch targets. Project identity, partial-coverage notices, list filters, loading controls, chart navigation and error Retry remain available. Live Gantt polling is unchanged; there was no separate API endpoint exclusively used by Refresh tracks.

Capture command with `pnpm dev:mock --host 127.0.0.1 --port 4178` running:

```sh
node docs/evidence/work-header-compact/capture.mjs after
```

This sandbox required `PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-browsers`, `FONTCONFIG_FILE=/tmp/aq-fonts.conf`, and `LD_LIBRARY_PATH=/tmp/aq-browser-libs/usr/lib/x86_64-linux-gnu:/tmp/aq-browser-libs/lib/x86_64-linux-gnu` for browser dependencies extracted under `/tmp`. Measurements are in the adjacent JSON files. These are mock-server source captures, not live infrastructure or compiled-bundle qualification. No PR was created or commit made, per sandbox instructions; these files are retained for inclusion in the PR.
