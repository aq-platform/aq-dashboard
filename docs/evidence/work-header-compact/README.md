# Work header density

Reference: `docs/design/02-work-explorer-v3.png` and product design §4. Delivered subset: the Work header and spacing above dependency tracks. Shared shell, navigation defaults, chart behavior and task actions are preserved. Full-page design acceptance is outside this change.

The retained task checkpoint includes these Playwright viewport screenshots against the Vite mock server, using explicitly labelled deterministic fixtures. Its original capture notes identify the before images as the untouched workspace and the after images as this change. This recovery attempt visually reviewed all four retained images for readable controls, clipping and page overflow; it could not recapture them because the sandbox has no browser installed.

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

The browser environment above describes the original capture attempt, not the recovery sandbox. Recovery verification on 2026-12-13 attempted `PLAYWRIGHT_BROWSERS_PATH=/opt/aq-browser/browsers pnpm exec playwright test tests/work-header.spec.ts tests/work-gantt.spec.ts --workers=1 --max-failures=1 --output=/tmp/aq-playwright-results`: Chromium launch failed because its executable is absent (1 failed, 13 not run). Full Playwright and fresh visual qualification remain unverified here. Header regression coverage now also includes 768px, 1199px and 1200px breakpoints and retained List controls.

Recovery checks: `pnpm typecheck` and `pnpm lint` passed. `pnpm test` exited 143 without a test summary; the agent did not stop it. `pnpm test src/features/work/Work.test.tsx src/features/work/workView.test.ts src/features/work/gantt/ganttLayout.test.ts` passed all 35 tests in 3 files. The full unit suite is not verified. Final source diff was reviewed against the supplied `/aq/main` tree; this checkout has no Git history to compare against the older recorded base. No PR publication was attempted.
