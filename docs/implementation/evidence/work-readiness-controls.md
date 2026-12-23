# Work readiness controls

Reference: `docs/design/02-work-explorer-v3.png`, product design §4, and this task's approved replacement filter row (the reference predates the readiness chips).

Delivered subset: the shared List/Gantt filter row, Open/work-state/history grouping, server-scoped open-state counts, short list reasons, Ready bar styling, and readiness ordering. Existing status icons, controls and design tokens are reused. The inspector continues reading the server's work readiness.

Source: `contracts/live/human-graph` matches all 11 published files from the authorized AQ Server revision `ec2f4a7e854379950d935d76fd1daf8e896ed8a2`; the source record includes their hashes. The project endpoint accepts readiness states only; Done/Canceled retain lifecycle filtering of its history pages. Project history pages without readiness show “Readiness unknown” for active rows.

Verification (Codex, 2026-12-16):

- `pnpm test -- src/features/work/Work.test.tsx src/features/work/readinessControls.test.tsx src/features/work/taskWork.test.ts src/features/work/gantt/ganttLayout.test.ts src/api/adapters/humanGraph.test.ts`: 81 tests passed. Covers both scopes, all filters in both views, shared URLs, counts, reasons, ordering and status agreement.
- `pnpm typecheck`: passed.
- `pnpm exec vite build --outDir /tmp/aq-dashboard-dist`: passed with the existing large-chunk warning.
- `node scripts/check-bundle.mjs /tmp/aq-dashboard-dist`: passed; no mock code or fixtures.
- `sha256sum -c /tmp/readiness-pin.sha256` in `contracts/live/human-graph`: all 11 source hashes passed; files were also compared byte-for-byte with the approved source.
- `python3 scripts/check-G3-contracts.py`: unavailable because this sandbox lacks Python's `jsonschema` module (and pip); the independent source/hash checks above passed.

Desktop and phone captures: unavailable; no browser is installed in this sandbox. The production bundle was built under `/tmp`, but browser rendering and live-server behavior were not reviewed. Source and jsdom review do not establish full-page visual acceptance; that review remains open.

## Required-check repair (2026-12-16)

The successor checkout retained the implementation above. This increment updates readiness fixtures and request assertions in `LabelProgress.test.tsx`, supplies matching list/work Held responses in `TaskInspector.test.tsx`, and removes the inspector's Active badge fallback when its work read is unavailable. The label adapter is unchanged. Readiness count fixtures now narrow totals for selected-state requests, verifying that the separate count read preserves other chip counts.

Checks run in this checkout:

- `pnpm test -- src/features/work/TaskInspector.test.tsx src/features/work/LabelProgress.test.tsx src/features/work/Work.test.tsx src/features/work/readinessControls.test.tsx src/features/work/gantt/ganttLayout.test.ts src/api/adapters/humanGraph.test.ts`: initially 6 failed / 125 passed; after the fixture changes, 1 failed / 130 passed. All five files other than TaskInspector passed. The remaining failure was an overly broad new assertion matching lifecycle text elsewhere in the inspector; it was scoped to the status badge and rechecked below.
- `pnpm test -- src/features/work/TaskInspector.test.tsx src/features/work/inspector/taskRecovery.test.tsx src/features/work/taskWork.test.ts`: 77 passed after the assertion correction.
- `pnpm test -- src/features/work/readinessControls.test.tsx`: 12 passed after strengthening the count fixtures. Covers both scopes, every filter, state agreement, Ready ordering, legacy URLs, accessible counts, keyboard navigation and view switching.
- `pnpm exec tsc -p tsconfig.app.json --tsBuildInfoFile /tmp/aq-app.tsbuildinfo && pnpm exec tsc -p tsconfig.node.json --tsBuildInfoFile /tmp/aq-node.tsbuildinfo`: passed. An initial attempt to use `tsc -b --tsBuildInfoFile` was rejected (TS5094); these project checks use the supported option combination and keep build information under `/tmp`.
- `pnpm exec vite build --outDir /tmp/aq-dashboard-dist && node scripts/check-bundle.mjs /tmp/aq-dashboard-dist`: passed, with the existing large-chunk warning; no mock code or fixtures in the production bundle.
- A Python standard-library check compared all 11 files recorded in `contracts/live/human-graph/source.json` with both their recorded SHA-256 hashes and the authorized read-only server source: all matched. The contract files needed no further changes.

Reviewed this increment's source/test diffs. No browser is installed at `/opt/aq-browser`, `/usr/bin/chromium` or `/usr/bin/google-chrome`; desktop/phone visual acceptance and live-server verification remain open. `/aq/main` is absent, so comparison with that baseline was unavailable. No commit, push or result submission was performed.

## Lifecycle assertions and layout repair (2026-12-16, after 1bf6868)

The CI failure on 1bf6868 and the owner's retest were three tests still searching the whole page for "Active" or "Ready", which now also match the filter chips. Each check now looks at the task's own Gantt bar or list row and at the inspector badge (`[data-task-status]`), and the list fixtures carry the server's `state`, so no lifecycle check was loosened:

- `TaskActivate.test.tsx`: after activation the refreshed bar and badge show Ready, no longer Draft.
- `RecordActions.test.tsx`: a pending cancellation leaves the bar and badge on the served Running state, never Canceled.
- `HumanNodeWorkspace.test.tsx`: a row without server readiness shows "Readiness unknown" and never Ready.

New in `readinessControls.test.tsx`: tests for project-list Done and Canceled history. Reads send neither `state` nor the readiness sort, keep `q` and `label` on every page, and reach a matching task on the page after a page with no matches.

CSS (`WorkWorkspace.module.css`):
- The all-project toolbar now wraps once the chip row takes a full line. That toolbar sits outside `.header` and was still `nowrap` above 768px.
- Row status text no longer shrinks or breaks inside words. The title truncates instead. At 600px and below, the status drops to a second line under the title.

Checks: `pnpm test` (201 files, 2309 passed, 10 skipped); `pnpm exec tsc -p tsconfig.app.json --noEmit` and `-p tsconfig.test.json --noEmit` passed; `pnpm lint` passed; `pnpm exec vite build --outDir /tmp/aq-dashboard-dist && node scripts/check-bundle.mjs /tmp/aq-dashboard-dist` passed. There is still no browser, so the 1440/390/320px layout fixes have not been checked visually.

## Browser recovery on current main, December 16

The second browser shard on 551cd6fa failed on the Work header, task state
selectors and partial Gantt data. The repair integrates the neighborhood
limiter from #235 and preserves the server state when filling missing neighbors.
After integration, 23 focused Chromium checks passed, along with 26 focused
Gantt and readiness unit tests, typecheck and script lint. The browser run used
a manually started mock Vite server on loopback.

I checked List, Gantt and All projects with fixtures at 1440, 390 and 320 px.
The page kept the viewport width at all nine sizes. On desktop the project
search field is 418 px wide. On phones the search field gets its own row
and the status filters scroll horizontally. Reverse tabbing from All history
reached Canceled. The All projects fixture supplies the cross-project read
capability. These checks cover the Work controls. Live counts and placement
still need a check on the deployed dashboard.

All eleven human-graph files matched the SHA-256 pins and the exact bytes at
server ec2f4a7e854379950d935d76fd1daf8e896ed8a2. The G3 wrapper on main still
feeds the newer G2 schema into an older actions checker. In a temporary
protocol tree I used the read schema from f0c2ae9971df21c44cdf859a8e6fdabc2812ca8e
with the unchanged actions checker. All its compatibility fixtures passed.
The current G2, actions and human-graph pins passed their separate hash checks.
