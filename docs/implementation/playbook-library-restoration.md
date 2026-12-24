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

The fix makes the tree independent of the settings/inspection build flag and adapts library graphs into the existing `GraphWorkspace`/`GraphCanvas`. The current StepCard markup, icons, colors, dimensions, layout algorithm and stylesheet are retained. Source links, call trails, direct-step focus, compile feedback, saved versions and editing remain connected. Call-enabled graphs reserve double-click for following a call; other graphs retain double-click zoom. Immutable artifact links and explicit `view=definitions`/deployment routes still open their existing inspection views.

A single shared renderer prevents the two library implementations from drifting. The unmocked default-route regression checks the tree, selection URL, header facts, tabs, React Flow card structure/icons, graph controls and inspector together. Existing call-navigation, compile/version, editing and inspection tests exercise the combined implementation.

## Regression evidence

`pnpm test src/features/playbooks/ScopedLibrary.test.tsx -t 'default library keeps'` was run with two temporary mutations, each reverted afterward:

- Disconnecting the tree failed with `Unable to find role="tree" and name "Scoped playbooks"`.
- Restoring the old `ScopedWorkflow.tsx` failed the `react-flow__node-step` class assertion.

Both runs exited 1 as expected. The final restored source is checked separately. The new `tests/playbooks-library.spec.ts` exercises desktop, 390px and 320px widths in both build modes and attaches restored-page PNGs when run with Chromium. The older scoped browser tests now assert the shared renderer rather than the replaced SVG/button renderer.

## Visual evidence limits

Reference: `docs/design/06-playbooks.png` and the library hierarchy in the product design/visual acceptance instructions. Delivered source subset: library tree, selected-playbook header and tabs, using the current graph renderer. Run-history composition is retained. Reviewer: implementation agent, source/component review only.

`pnpm exec playwright test tests/playbooks-library.spec.ts --project=chromium --workers=1 --output=/tmp/aq-playbook-browser` failed all three cases before page launch: the Chromium headless-shell executable is missing. `/opt/aq-browser` is absent. No browser was downloaded, no before/after screenshots were captured or reviewed, and visual acceptance is not established. Screenshot access was requested from the supervisor. Desktop/phone screenshot comparison and live qualification remain outstanding; no old image is presented as a restored-page capture.

The production bundle was built with `pnpm exec vite build --outDir /tmp/aq-playbook-dist`; `node scripts/check-bundle.mjs /tmp/aq-playbook-dist` reports no mock code or fixtures. It was not reviewed in a browser. `node scripts/bundle-manifest.mjs /tmp/aq-playbook-dist` cannot run without a managed checkout's Git metadata; AQ must generate release provenance on publication.

AQ's fetch endpoint returned `ea34b3e920440d3be731daab1655a6396987d92d` for latest `main`, equal to the supplied task head. No new merge or conflict resolution was necessary, and no commits or pushes were made. Versions were not changed.

## Final local checks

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
