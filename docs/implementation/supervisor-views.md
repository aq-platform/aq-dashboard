# Long-running supervisor views (P11 dashboard)

`/supervisors` displays phase, running since, restart count, unread count, open
findings and the last command. Its links open the existing global or project
conversation at `/supervisor?supervisor=…`. Global Chat is the existing owner chat,
with the same discovery, history, enqueue and receipt handling. The shell still
owns the conversation; changing tabs hides it without discarding its draft.

The list contract is `contracts/live/supervisors/list.example.json`, published by
aq-server at the revision recorded in that directory's `source.json`. The adapter
accepts older lists without the new observations and displays missing facts as
an em dash, preserving zero counts. It validates supplied observations.

The checkout does not contain the referenced 2026-11-28 plan or published pane
fixtures. The pane client currently uses these rollout assumptions, isolated in
`src/api/supervisorPanes.ts` and `src/api/manualTerminalClient.ts`:

- GET `/api/supervisors/:id/inbox`, `/actions`, `/notes`: paged `items` and optional
  `next_cursor`; named `inbox`, `supervisor_actions` and `notes` collections are
  also accepted. These views inspect records; they do not mutate them.
- POST `/api/supervisors/:id/terminal/connect` and WebSocket
  `/api/supervisors/:id/terminal/live` use the manual-session fixed-grid stream.
  Input is disabled unless connect returns `owner_input: true`. Missing grants
  keep it read-only. Input is never queued or replayed after disconnect.

The non-chat pane envelopes, endpoint paths and `owner_input` grant need
qualification against the matching server; the local tests are explicitly
frontend test doubles, not published server contract evidence. Missing APIs
render an unavailable state and Retry in the selected pane.

Visual subset: list and five-tab navigation, preserving the full/docked chat
composition from `09-supervisor-full-desktop.png` and
`12-supervisor-mobile.png`. `tests/supervisor-views.spec.ts` captures labelled
fixture list, Chat and Notes at 1440, 390 and 320 pixels under `/tmp`. The new list
and record views have no separately approved mockup. Live nonempty supervisor
terminal and pane data, and whole-page visual acceptance, remain unqualified.

## Retained attempt verification

- `npm test > /tmp/aq-supervisor-npm-test.log 2>&1`: exit 0; 169 test files passed, 1,804 tests passed and three skipped. jsdom emitted its existing canvas and scrollTo implementation notices.

- `npm test -- src/api/supervisors.test.ts src/api/supervisorPanes.test.ts src/api/manualTerminalClient.test.ts src/api/adapters/supervisorLiveContract.test.ts src/features/supervisor/SupervisorViews.test.tsx src/features/supervisor/SupervisorConversation.test.tsx`: 63 tests passed across six files.
- `npm run typecheck`: passed after removing an unsupported MSW test option.
- `PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright pnpm exec playwright test tests/supervisor-views.spec.ts --output=/tmp/aq-supervisor-playwright --workers=1`: three passed at 1440, 390 and 320 pixels. An earlier run exposed phone tab overflow, fixed by allowing the tab row to shrink and scroll within its own region. Chromium initially lacked system libraries; dependency installation reported package configuration failures, but installed libraries allowed these browser checks to run.
- `pnpm exec vite build --outDir /tmp/aq-supervisor-dist --emptyOutDir`: passed with a chunk-size warning.
- `node scripts/check-bundle.mjs /tmp/aq-supervisor-dist`: passed (no mock code or fixtures).
- `node scripts/bundle-manifest.mjs /tmp/aq-supervisor-dist`: unavailable, because source provenance requires Git metadata, which this sandbox checkout lacks.

Reviewer: implementation agent. Served visual evidence: Vite mock development
server, not the production bundle. Reviewed desktop and phone captures are in
[evidence/supervisor-views](evidence/supervisor-views/). Chat uses the published
empty history shape; list and Notes are nonempty labelled fixtures. Phone tables
and tabs scroll inside their own regions; the page itself does not overflow.

## Browser-check follow-up (2026-11-30)

The retained implementation adds a Chat tabpanel between the conversation and
its presentation surface. Two dock checks still assumed that surface was the
conversation's immediate parent. They now locate the nearest `data-mode`
ancestor, retaining the existing geometry, border, phone-navigation and axe
assertions. No assertions were removed or deadlines increased.

The supervisor-view browser fixtures now exercise a connected fixed-grid terminal
without an owner-input grant, draft retention through all five tabs, and axe
checks of the list and record view at 1440, 390 and 320 pixels. The terminal
capture exposed a layout defect: output collapsed to its minimum height. The
Terminal tab now uses a flex column and gives the terminal the remaining height;
its browser check asserts that fit. Hidden tabpanels still use `display: none`.

Commands and results for this follow-up:

- `npm test > /tmp/aq-supervisor-npm-test.log 2>&1`: exit 0; 169 files passed, 1,812 tests passed and three skipped. The full run completed in 632.20 seconds, with existing jsdom canvas/scrollTo notices.
- `npm test -- src/features/supervisor/SupervisorViews.test.tsx src/api/manualTerminalClient.test.ts src/api/supervisors.test.ts src/api/adapters/supervisorLiveContract.test.ts src/api/supervisorPanes.test.ts > /tmp/aq-supervisor-focused.log 2>&1`: exit 0; five files, 35 tests passed, including published fixtures and missing/present owner-input grants.
- `npm run typecheck > /tmp/aq-supervisor-typecheck-final.log 2>&1`: exit 0 after the final source change.
- `PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright pnpm exec playwright test tests/supervisor-dock.spec.ts tests/supervisor-views.spec.ts --output=/tmp/aq-supervisor-browser-final --workers=1 > /tmp/aq-supervisor-browser-final.log 2>&1`: exit 0; seven tests passed, including dock geometry and axe checks. This preceded the terminal-height correction.
- `PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright pnpm exec playwright test tests/supervisor-views.spec.ts --output=/tmp/aq-supervisor-terminal-fit --workers=1 > /tmp/aq-supervisor-terminal-fit.log 2>&1`: exit 0; three tests passed after the correction, including terminal fit at each viewport.

Earlier failed checks were retained under `/tmp`: the same five supervisor spec
files (views, chrome, viewport, dock, launcher) with `--workers=2` and
`--output=/tmp/aq-supervisor-browser-before` could not launch Chromium because
system libraries were missing. After installing libraries, the run with
`--output=/tmp/aq-supervisor-browser-repro` passed 17 and failed three initial-page
loading assertions under concurrent unit-test load. All four dock checks passed
in the subsequent single-worker run. The chrome, viewport and launcher specs
passed in the reproduction run. The entire repository browser suite was not run.

`PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright pnpm exec playwright install --with-deps chromium`
failed on sandbox user-switching restrictions. Browser download via
`PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright pnpm exec playwright install chromium`
passed. Dependency installation with `APT_CONFIG=/tmp/aq-apt.conf` and downloads
in `/tmp/aq-apt-archives` installed the libraries needed to run the tests, but
returned exit 1 for package-configuration errors. The passing browser runs above
are the evidence that Chromium worked here.

Reviewed source changes using `diff -u` against copies of the supplied files in
`/tmp/aq-supervisor-original`; this checkout has no Git metadata. Reviewed actual
1440px and 390px terminal screenshots, as well as list/Chat/Notes captures. New
terminal captures are in `evidence/supervisor-views/aq-supervisor-terminal-1440.png`
and `aq-supervisor-terminal-390.png`. Reviewer: implementation agent; served
application: Vite mock mode with labelled frontend fixtures. The terminal now
fills its tab and phone controls remain above navigation. These captures do not
qualify live server pane contracts or a production bundle. Published pane
fixtures and the referenced P11 plan are still absent from this checkout; the
rollout assumptions documented above remain the implementation boundary.
