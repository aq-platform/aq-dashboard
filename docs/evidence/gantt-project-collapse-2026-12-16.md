# Gantt project collapse evidence

Task: `32d0f9df-b5bb-4586-8e87-915b9d72609d`.

Delivered subset: project disclosures in the shared, grouped Overview “Work in motion” and Work Gantt. Native buttons expose `aria-expanded`, retain the pinned project rail, and support Enter/Space. Collapsed rows contain only the project name. Only expanded projects enter the Gantt query observer list; removing an observer cancels its in-flight reads and stops its polling. Reopening refreshes even fresh cached tracks. No new live subscriptions were introduced.

Defaults use project bindings and supervisor fleet metadata, without reading tasks: enabled projects with a running supervisor expand; disabled projects and projects without a running supervisor collapse. Unknown control data stays collapsed. Local storage saves explicit toggles and overrides later defaults. Existing single-project charts have no project grouping and retain their direct task view.

## Executed checks

- `pnpm test src/features/work/gantt/ProjectExpansion.test.tsx src/features/work/gantt/ganttData.test.ts src/features/work/gantt/ganttLayout.test.ts src/features/work/gantt/LoadMoreProjects.test.tsx` — passed, 17 tests. Five new component tests cover defaults, one-row summaries, zero task/graph/cross-project reads for collapsed groups, keyboard toggles, loading, persistence after remount with a fresh query cache, polling shutdown/resumption, abort on collapse, and refresh on immediate reopen.
- `pnpm test src/features/overview/Overview.test.tsx` — passed, 19 tests. Updated task-link assertions to explicitly expand the stopped fixture. An earlier run hit the shared lazy-route setup hook deadline; a later run exposed the old always-expanded assertion, which was updated for the requested behavior. jsdom reports its existing unsupported canvas context warning.
- `pnpm typecheck` — passed.
- `pnpm exec vite build --outDir /tmp/aq-gantt-dist` — passed. Vite reports a chunk-size warning; build output stays outside the workspace.
- `node scripts/check-bundle.mjs /tmp/aq-gantt-dist` — passed: no mock code or fixtures.
- `node scripts/bundle-manifest.mjs /tmp/aq-gantt-dist` — failed because source provenance invokes `git rev-parse HEAD`, and this sandbox has no `.git`. No provenance was fabricated.
- `pnpm exec playwright test tests/work-gantt.spec.ts --project=chromium --grep 'project groups default' --output=/tmp/aq-gantt-playwright` — could not launch Chromium: the Playwright executable is absent. No browser was downloaded. No screenshots were produced.

## Visual review status

References inspected: `docs/design/01-overview-v3.png`, `docs/design/02-work-explorer-v3.png`, the manifest, visual acceptance instructions, and product design §4 (including the approved pinned-rail Gantt update).

Reviewer: implementing agent, source/reference review only. Desktop and phone rendered review remains unverified. The new browser test attaches `gantt-expanded-desktop.png`, `gantt-expanded-phone.png`, `gantt-collapsed-desktop.png`, and `gantt-collapsed-phone.png` when run with an installed browser. Its data is explicitly labelled “Fixture”. These attachments were not generated here.

Served bundle review: not performed; production assets compiled under `/tmp/aq-gantt-dist`, but no browser is available. This increment does not claim full-page visual acceptance or verified pixel composition.

Final source diffs were reviewed against the read-only `/aq/main` copy. No commits or pushes were made.
