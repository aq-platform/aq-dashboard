# Awaiting checks in Work

Reference: `docs/design/02-work-explorer-v3.png`, product design §4 and the approved dependency Gantt direction in `docs/design/visual-acceptance.md`.

Delivered subset: project and all-project List/Gantt delivery status. Server `held` tasks with a current `awaiting_checks` reason show a clock-check icon, lime bar/status text, tooltip and delivery legend. `merge_queued` renders green; failed checks retain ordinary held/orange with the server's failure explanation. Awaiting checks retains held filtering, counts and Gantt ordering. No PR/check inference or new readiness enum.

Contract fixture provenance: the seven cases supplied by the pinned assignment from aq-server `d026f66b0469a043b33444f9885bbdbdb6dc236e`, `protocol/human-graph/v1/awaiting-checks.md` and `examples/awaiting-checks.json`, copied to `src/test/fixtures/awaiting-checks.json`. Unknown/missing reasons, absent codes/expiry, expired evidence, retained reads and offline reads keep held rendering. Expiry is exclusive and invalidates task-list/Gantt queries for refresh. Neighborhoods without authoritative list reasons keep ordinary readiness rendering.

Validation:

- `pnpm test -- src/features/work/awaitingChecks.test.tsx src/features/work/readinessControls.test.tsx src/features/work/gantt/ganttData.test.ts src/features/work/gantt/ganttLayout.test.ts`: 42 tests across four files. Covers all seven fixture cases, older-server fallback, exclusive expiry, refresh, offline/retained fallback, icon/tooltip/legend, both project scopes and list/Gantt transitions. Existing readiness/filter/layout tests are included.
- `pnpm typecheck`: TypeScript source, tests and configuration.
- `pnpm exec vite build --outDir /tmp/aq-dashboard-dist` and `node scripts/check-bundle.mjs /tmp/aq-dashboard-dist`: production compilation and mock exclusion check. Artifacts remain outside the workspace.
- WCAG AA small-text contrast (tested from the actual token values): light lime `#596800` is 6.17:1 on white and 5.44:1 on `#eef1f5`; dark lime `#d4e57a` is 13.45:1 on canvas, 12.08:1 on panel, and 10.55:1 on raised surfaces. CSS `light-dark()` selects the appropriate variant for the active colour scheme. This repository currently exposes a dark theme only; a complete light theme is outside this task.

Review: agent reviewed the named reference, source diff and component output assertions. Desktop/phone captures and rendered visual review are **not verified**: this sandbox has no installed browser. No full-page visual acceptance is claimed. The compiled bundle was built, not browser-served for visual acceptance. Bundle manifest generation cannot run in this managed tree because its provenance script requires a local `.git`; AQ must run it after publication. Hosted CI remains pending.

Main integration: AQ's authorized fetch returned `875ac0d7ee1dc7659e24810a4ec55e17834f4bd2`, identical to the supplied checkout head. No incoming merge or conflict resolution was needed. AQ retains publication responsibility; no commits or pushes were made.
