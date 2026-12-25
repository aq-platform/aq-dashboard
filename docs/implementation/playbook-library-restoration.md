# Playbook library restoration

The library tree now opens at `/playbooks` in both ordinary and scoped builds. Selecting a server or project playbook reads its detail and compiled graph through the existing `/api/playbooks/library/`, `/{id}` and `/{id}/graph` routes. No production data or alternate server routes were added. Empty, failed and denied library reads retain their explicit states. Live server availability was not checked in this sandbox.

## History finding

The supplied history does **not** show a later change deleting the D2 tree. D2 task `9791f003-5259-49c6-a362-6b953ce3784b` landed as `7d4c0654f2543d5d67727fa1f4ea7e764c07da1c`, merged by `658a22c`. That change itself connected `ScopedLibrary` only through `scopedPlaybooks ? <ScopedLibrary /> : <LibraryPanel ... />`, with `scopedPlaybooks` true only for `VITE_SCOPED_PLAYBOOKS=true`. Ordinary builds therefore disconnected the tree, tabs and selected-playbook header from the start. The ordinary catalog still used the current React Flow renderer; the scoped library had a separate, older renderer.

`0398115` (Connect scoped playbook workflows, settings and manual runs to AQ, #220) corrected the library route prefix to `/api/playbooks/library` and retained that gate. `8a66625` (Ship the scoped playbook library in the dashboard release bundle, #221) enabled the flag in tagged release builds, but retained the ordinary-build disconnect. The history supports a build-dependent disconnect, not a subsequent tree-removal commit. This sandbox cannot identify the bundle the owner actually viewed.

History was inspected using:

```sh
git -c safe.directory=/aq/git-source --git-dir=/aq/git-source log --all -S 'scopedPlaybooks ?' --oneline -- src/features/playbooks/Playbooks.tsx
git -c safe.directory=/aq/git-source --git-dir=/aq/git-source show 7d4c065 -- src/features/playbooks/Playbooks.tsx src/features/playbooks/scopedContracts.ts
git -c safe.directory=/aq/git-source --git-dir=/aq/git-source show 0398115 -- src/features/playbooks/scopedContracts.ts src/features/playbooks/Playbooks.tsx
git -c safe.directory=/aq/git-source --git-dir=/aq/git-source show 8a66625 --stat
```

The fix makes the tree independent of the settings/inspection build flag and adapts library graphs into the existing `GraphWorkspace`/`GraphCanvas`. The current StepCard elements, icons, colors, dimensions, layout algorithm and stylesheet are retained. Literal word-boundary spaces support accessible names without changing the card layout. Source links, call trails, direct-step focus, compile feedback, saved versions and editing remain connected. Call-enabled graphs reserve double-click for following a call; other graphs retain double-click zoom. Immutable artifact links and explicit `view=definitions`/deployment routes still open their existing inspection views.

A single shared renderer prevents the two library implementations from drifting. The unmocked default-route regression checks the tree, selection URL, header facts, tabs, React Flow card structure/icons, graph controls and inspector together. Existing call-navigation, compile/version, editing and inspection tests exercise the combined implementation.

## Regression evidence

`pnpm test src/features/playbooks/ScopedLibrary.test.tsx -t 'default library keeps'` was run with two temporary mutations, each reverted afterward:

- Disconnecting the tree failed with `Unable to find role="tree" and name "Scoped playbooks"`.
- Restoring the old `ScopedWorkflow.tsx` failed the `react-flow__node-step` class assertion.

Both runs exited 1 as expected. The final restored source is checked separately. The new `tests/playbooks-library.spec.ts` exercises desktop, 390px and 320px widths in both build modes and attaches restored-page PNGs when run with Chromium. The older scoped browser tests now assert the shared renderer rather than the replaced SVG/button renderer.

## Previous attempt: visual evidence limits

Reference: `docs/design/06-playbooks.png` and the library hierarchy in the product design/visual acceptance instructions. Delivered source subset: library tree, selected-playbook header and tabs, using the current graph renderer. Run-history composition is retained. Reviewer: implementation agent, source/component review only.

`pnpm exec playwright test tests/playbooks-library.spec.ts --project=chromium --workers=1 --output=/tmp/aq-playbook-browser` failed all three cases before page launch: the Chromium headless-shell executable is missing. `/opt/aq-browser` is absent. No browser was downloaded, no before/after screenshots were captured or reviewed, and visual acceptance is not established. Screenshot access was requested from the supervisor. Desktop/phone screenshot comparison and live qualification remain outstanding; no old image is presented as a restored-page capture.

The production bundle was built with `pnpm exec vite build --outDir /tmp/aq-playbook-dist`; `node scripts/check-bundle.mjs /tmp/aq-playbook-dist` reports no mock code or fixtures. It was not reviewed in a browser. `node scripts/bundle-manifest.mjs /tmp/aq-playbook-dist` cannot run without a managed checkout's Git metadata; AQ must generate release provenance on publication.

AQ's fetch endpoint returned `ea34b3e920440d3be731daab1655a6396987d92d` for latest `main`, equal to the supplied task head. No new merge or conflict resolution was necessary, and no commits or pushes were made. Versions were not changed.

## Previous attempt: local checks

```sh
pnpm test src/features/playbooks/ScopedLibrary.test.tsx src/features/playbooks/ScopedCallNavigation.test.tsx src/features/playbooks/ScopedStepInspector.test.tsx src/features/playbooks/ScopedEditing.test.tsx src/features/playbooks/CurrentCatalog.test.tsx src/features/playbooks/Playbooks.test.tsx src/features/playbooks/LoadedDefinitions.test.tsx src/features/playbooks/PlaybookActions.test.tsx
# Exit 0: 8 files, 98 tests passed.
pnpm typecheck
# Exit 0.
pnpm lint
# Exit 0: build/release script syntax lint passed.
pnpm exec vite build --outDir /tmp/aq-playbook-dist
# Exit 0: production build completed (existing chunk-size advisory).
node scripts/check-bundle.mjs /tmp/aq-playbook-dist
# Exit 0: no mock code or fixtures.
cmp /aq/main/src/features/playbooks/WorkflowGraph.module.css src/features/playbooks/WorkflowGraph.module.css
# Exit 0: graph stylesheet unchanged.
```

An additional source comparison confirmed that `StepCard` markup is identical to supplied main. Earlier implementation test failures were corrected before the final 98-test run. jsdom emits its existing canvas-context warning; no final component tests failed. Browser launch failures and manifest/provenance limitations above remain unresolved.

`VITE_SCOPED_PLAYBOOKS=true pnpm test src/features/playbooks/ScopedLibrary.test.tsx -t 'default library keeps'` also exited 0 (1 passed, 20 deliberately unselected), confirming the combined route regression in scoped mode. Final diff checks across all 14 changed/new paths found no whitespace errors or conflict markers.


## December 25: repair the retained change's browser regressions

The ordinary library no longer depends on `VITE_SCOPED_PLAYBOOKS`. The project-without-playbooks browser test now expects inherited server playbooks in the library in both build modes; deployment inspection keeps its namespace-scoped catalog expectation in both modes. No library API handlers or fixture data were changed for this repair.

Scoped React Flow node names now use the same human-readable kind, optional Start badge and title as the visible card. For example, the first recovery node is named `Join Start First join`, rather than `join First join`; a return node uses `Finish`. Literal spaces also separate the kind, Start badge and title: axe otherwise joins adjacent text nodes into words such as `JoinStartFirst`, even when CSS visually separates them. The fix preserves card elements, icons, graph geometry and CSS. The regression checks the complete visible card text against its accessible name. The scoped workflow browser test uses the existing Fit view control after opening the inspector, since that reduces the canvas width and can move the next node outside the viewport. A new component regression checks all seven node kinds, their visible titles, current React Flow classes and the entry badge. Existing selection, version and call-navigation tests use these accessible names.

The combined browser regression checks opening and closing the inspector and returning focus to the graph before taking a full-page capture. Initial library/compile reads and the library reload use the same 30-second assertion budget as the existing page-header browser tests. Screenshot capture is separate from the inspector lifecycle assertions.

Local component verification:

```sh
pnpm test src/features/playbooks/ScopedLibrary.test.tsx src/features/playbooks/ScopedCallNavigation.test.tsx src/features/playbooks/ScopedStepInspector.test.tsx src/features/playbooks/ScopedEditing.test.tsx src/features/playbooks/CurrentCatalog.test.tsx src/features/playbooks/Playbooks.test.tsx src/features/playbooks/LoadedDefinitions.test.tsx src/features/playbooks/PlaybookActions.test.tsx --maxWorkers=1 --hookTimeout=60000
# Exit 0: 8 files, 99 tests passed. The hook budget accommodates cold lazy-route imports in this sandbox.
pnpm typecheck
# Exit 0.
pnpm lint
# Exit 0.
pnpm exec vite build --outDir /tmp/aq-playbook-final-dist --emptyOutDir
# Exit 0: production build completed; existing chunk-size advisory.
node scripts/check-bundle.mjs /tmp/aq-playbook-final-dist
# Exit 0: no mock code or fixtures.
```

The initial parallel component run hit cold-import hook deadlines; subsequent terminal-session checks completed normally. Several earlier pipe sessions ended with status 143 and are not counted as successful checks. Browser dependencies were initially absent. Playwright Chromium was downloaded under `/tmp/aq-browsers`; its dependency installer exited 1 on package configuration, but the installed libraries permit Chromium to launch. Fresh fixture captures at 1440px and 320px were reviewed: the tree/header/tabs and current graph cards remain present, and the inspector has a visible exit. Full visual comparison and live-server qualification remain separate; no live API availability claim is made here.

### Main integration

AQ fetched main `9374ba22694e3eca1582fa25472b990dbe45378d`. A temporary checkout merged it with `git merge --no-commit --no-ff origin/main` without conflicts, and its complete tracked tree was copied to the authorized workspace. Every one of the six incoming Supervisor paths was inspected and verified byte-for-byte against main; the graph stylesheet also matches main. The final diff against main contains only the playbook restoration paths.

The request to AQ's workspace commits endpoint to record the merge ended with status 143 without a response. Branch integration is therefore **not confirmed**: copying the resolved tree does not record merge ancestry. The supervisor was notified (message `46465972-fa9f-4056-adb0-951360f5580c`). AQ must record or integrate main when publishing; there are no unresolved conflict paths in the supplied tree. No local Git commits or pushes were made, and no version numbers changed.


### Final browser evidence

Both relevant browser shards ran in ordinary and scoped modes. These initial runs exposed the stale project/deployment expectation, text-boundary accessibility mismatch, and a test clicking a node outside the resized canvas; they also hit several whole-test/read deadlines. They are **not** reported as green:

| Build flag | Shard | Passed | Failed | Skipped | Exit |
| --- | --- | ---: | ---: | ---: | ---: |
| false | 1/2 | 18 | 5 | 0 | 1 |
| false | 2/2 | 16 | 6 | 38 | 1 |
| true | 1/2 | 29 | 1 | 12 | 1 |
| true | 2/2 | 37 | 4 | 0 | 1 |

Exact shard commands, with `browser_mode=false,true` and `browser_shard=1,2`:

```sh
CI=1 VITE_SCOPED_PLAYBOOKS="$browser_mode" PW_PORT=4788 PW_LOOKUP_PORT=4790 PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-browsers pnpm exec playwright test 'tests/.*playbook.*spec.ts' --shard="$browser_shard/2" --workers=1 --output="/tmp/aq-playbook-browser-$browser_mode-$browser_shard"
```

After the final repairs, every failing case was selected for a fresh run, with extra viewport coverage for the shared library and compile/version views. The sandbox retry commands raise only the whole-test budget to 90 seconds; they retain the content, DOM, focus, overflow and axe assertions. Repository-wide test budgets were not changed. The final results were **13/13 ordinary cases and 9/9 scoped cases passed**, both exit 0. In particular, full workflow WCAG audits pass at 1440/390/320px and compile/saved-version WCAG audits pass at 1440/390px. The complete 99-test component command above was also repeated after the literal-spacing fix and passed; final typecheck, lint, production build and mock-exclusion checks passed.

Exact final retry commands:

```sh
CI=1 VITE_SCOPED_PLAYBOOKS=false PW_PORT=4888 PW_LOOKUP_PORT=4890 PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-browsers pnpm exec playwright test 'tests/.*playbook.*spec.ts' --project=chromium --grep 'a project without playbooks can open the same view across all projects|definition rows and detail keep full digests under Technical identity|empty, failed and unavailable scenarios switch playbook reads|library tree and current node renderer stay together at 1440px|library tree and current node renderer stay together at 320px|library tree and current node renderer stay together at 390px|run detail and activation detail share one back control above the H2|run filters survive a reload and carry into run links|start run offers typed inputs from the current binding' --workers=1 --timeout=90000 --output=/tmp/aq-playbook-retry-false
CI=1 VITE_SCOPED_PLAYBOOKS=true PW_PORT=4888 PW_LOOKUP_PORT=4890 PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-browsers pnpm exec playwright test 'tests/.*playbook.*spec.ts' --project=chromium --grep 'a project without playbooks can open the same view across all projects|compile feedback and saved versions|library tree and current node renderer stay together|scoped workflow reflows and meets WCAG A/AA at 1440px|scoped workflow reflows and meets WCAG A/AA at 320px|scoped workflow reflows and meets WCAG A/AA at 390px' --workers=1 --timeout=90000 --output=/tmp/aq-playbook-retry-true
```

The full original-budget shards were not rerun wholesale after the repairs. Hosted CI on AQ's published revision remains pending, as does release provenance/manifest generation in AQ's managed Git checkout. Live-server qualification and full visual comparison remain unverified. Fresh final-source fixture captures at 1440px and 390px were reviewed against the retained graph styling; all captures and test/build outputs stay under `/tmp`. Existing tracked evidence images were restored after running legacy screenshot tests. No screenshots, build output or dependency directory are part of the source handoff.

A final fetch still returned main `9374ba22694e3eca1582fa25472b990dbe45378d`; no newer target changes were found. AQ must still confirm/record the merge ancestry described above. The resolved workspace has no remaining conflict paths; numbers remain unchanged and publication belongs to AQ.

Final source audit: 14 playbook-related paths differ from main, with no unexpected tracked or untracked files and no conflict markers. `git -C /tmp/aq-playbook-merge diff origin/main --check` and `cmp /aq/main/src/features/playbooks/WorkflowGraph.module.css src/features/playbooks/WorkflowGraph.module.css` both exited 0. The dependency directory installed for verification was removed before handoff.
