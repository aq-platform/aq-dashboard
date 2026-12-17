# Gantt project collapse evidence

Task: `32d0f9df-b5bb-4586-8e87-915b9d72609d`.

Delivered subset: project disclosures in the shared, grouped Overview “Work in motion” and Work Gantt. Native buttons expose `aria-expanded`, retain the pinned project rail, and support Enter/Space. Collapsed rows contain only the project name. Only expanded projects enter the Gantt query observer list; removing an observer cancels its in-flight reads and stops its polling. Reopening refreshes even fresh cached tracks. No new live subscriptions were introduced.

Defaults use project bindings and supervisor fleet metadata, without reading tasks: enabled projects with a running supervisor expand; disabled projects and projects without a running supervisor collapse. Unknown control data stays collapsed. Local storage saves explicit toggles and overrides later defaults. Existing single-project charts have no project grouping and retain their direct task view.

## Executed checks

- `pnpm test` — passed, 209 test files (2367 passed, 10 pre-existing skipped for disabled feature flags). Includes `ProjectExpansion.test.tsx` (6 tests covering defaults, one-row summaries, zero task/graph/cross-project reads for collapsed groups, skipping `/api/projects` reads when no project supervisor is running, keyboard toggles, loading, persistence after remount with a fresh query cache, polling shutdown/resumption, abort on collapse, and refresh on immediate reopen), `Overview.test.tsx`, `SelectedProjectControl.test.tsx`, `readinessControls.test.tsx`, `LabelProgress.test.tsx`, `ganttData.test.ts`, `ganttLayout.test.ts`, and `LoadMoreProjects.test.tsx`.
- `pnpm lint` — passed.
- `pnpm typecheck` — passed (covers `src`, `contracts`, and `tests`).
- `pnpm exec vite build --outDir /tmp/aq-gantt-dist` — passed (2891 modules). Vite reports a chunk-size warning; build output stays outside the workspace.
- `node scripts/check-bundle.mjs /tmp/aq-gantt-dist` — passed: no mock code or fixtures.
- `node scripts/bundle-manifest.mjs /tmp/aq-gantt-dist` — not re-run (requires `.git` for `git rev-parse HEAD`, which is absent in this sandbox).
- Browser Playwright suite (`tests/work-gantt.spec.ts`, `tests/cross-project-dependencies.spec.ts`) — could not run in this sandbox because headless Chromium is absent and no browser was downloaded. No screenshots were produced.

## Visual review status

References inspected: `docs/design/01-overview-v3.png`, `docs/design/02-work-explorer-v3.png`, the manifest, visual acceptance instructions, and product design §4 (including the approved pinned-rail Gantt update).

Reviewer: implementing agent, source/reference review only. Desktop and phone rendered review remains unverified. The new browser test attaches `gantt-expanded-desktop.png`, `gantt-expanded-phone.png`, `gantt-collapsed-desktop.png`, and `gantt-collapsed-phone.png` when run with an installed browser. Its data is explicitly labelled “Fixture”. These attachments were not generated here.

Served bundle review: not performed; production assets compiled under `/tmp/aq-gantt-dist`, but no browser is available. This increment does not claim full-page visual acceptance or verified pixel composition.

Final source diffs were reviewed against the read-only `/aq/main` copy. No commits or pushes were made.
