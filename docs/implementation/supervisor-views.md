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

## Local verification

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
