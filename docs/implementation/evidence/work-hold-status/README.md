# Work hold status evidence

Reviewed the Work list and inspector against the [approved Work reference](../../../design/02-work-explorer-v3.png). The status chip sits beside the estimate in the existing inspector header. The details dialog preserves access to the Work list, filters and task actions when closed. The phone chip wraps without clipping, the dialog keeps Close in view at 390px, and the browser suite checks reflow at 320px. The existing list view and Gantt remain Work navigation options.

| Viewport | Status chip | Status details |
| --- | --- | --- |
| 1440 × 900 | [Desktop chip](work-merge-queue-chip-desktop.png) | [Desktop details](work-merge-queue-details-desktop.png) |
| 390 × 844 | [Phone chip](work-merge-queue-chip-phone.png) | [Phone details](work-merge-queue-details-phone.png) |

The screenshots show a labelled fixture at merge queue #3 with 8 of 10 checks passed. The merge queue is the next actor. The observation is November 5 at 23:58 UTC and the next scheduled check is November 6 at 00:05 UTC. The PR link has keyboard focus in the open captures.

## Local check results

| Check | Exact command | Outcome |
| --- | --- | --- |
| TypeScript | `pnpm typecheck` | Passed |
| Focused Work Vitest suite | `pnpm test src/features/work/inspector/taskHoldStatus.test.ts src/features/work/taskWork.test.ts src/features/work/TaskInspector.test.tsx src/features/work/TaskRole.test.tsx src/features/work/Work.test.tsx` | 119 passed across 5 files |
| Adapter and status fixtures with shared timestamp validation | `pnpm test src/features/work/inspector/taskHoldStatus.test.ts src/features/work/taskWork.test.ts` | 31 passed across 2 files |
| Production compilation and fixture exclusion | `pnpm exec vite build --outDir /tmp/aq-work-hold-production --emptyOutDir >/tmp/aq-work-hold-production-build.log && node scripts/check-bundle.mjs /tmp/aq-work-hold-production` | Passed. Vite reported a chunk-size warning and the bundle check found no mock code or fixtures |
| Fixture compilation | `VITE_FIXTURE_BUILD=true pnpm exec vite build --mode mock --outDir /tmp/aq-work-hold-fixture --emptyOutDir >/tmp/aq-work-hold-fixture-build.log` | Passed |
| Fixture preview | `pnpm exec vite preview --mode mock --outDir /tmp/aq-work-hold-fixture --host 127.0.0.1 --port 4190 --strictPort` | Served the compiled fixture bundle used by Chromium |

The following fixture-preview check passed all 19 selected tests in 59.7 seconds. It exercised refresh transitions, all four status colors at a minimum 4.5:1 text contrast, text labels, keyboard opening and closing, focus restoration, accessibility-tree labels, axe, phone reflow and task-operation regressions.

```sh
export LD_LIBRARY_PATH=/tmp/aq-work-apt/lib/usr/lib/x86_64-linux-gnu:/tmp/aq-work-apt/lib/lib/x86_64-linux-gnu FONTCONFIG_FILE=/tmp/aq-work-apt/fonts.conf PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright PW_PORT=4190
EVIDENCE_DIR=/tmp/aq-work-hold-verified-screens pnpm exec playwright test tests/work-held-repin.spec.ts tests/work-p1-qa-fixes.spec.ts tests/work-parity-p1.spec.ts -g 'merge queue status|refresh switches|the badge explains|held example names|task Results show|P1-01 fallback|P1-04|status shows the real readiness|labels show and Reprioritize|comments: an agent' --workers=1 --output=/tmp/aq-work-hold-verified-e2e >/tmp/aq-work-hold-verified-e2e.log 2>&1
```

Initial Chromium launch failed due to missing shared libraries. The sandbox refused the system install, so Chromium used libraries and fonts extracted under `/tmp`. An early preview run had two accessibility snapshot mismatches and was interrupted after the preview disconnected. Parallel retries reported browser crashes and read timeouts under the sandbox process limit. The serial check above passed the affected status, accessibility and operation cases. Browser and visual checks used the compiled fixture bundle from before switching to the equivalent shared timestamp validator. The 31 adapter and status cases and the production build passed after that change.

## Open verification

The pinned owner read supplies the legacy reasons, dependencies and check schedules. Live checks, merge queue details, owner approval, recovery activity and recorded success require the proposed server addition. The pinned schema is unchanged and the workspace list provided no server checkout. The screenshot and transition evidence uses deterministic fixtures for the addition. [Owner-read contract proposal](../../../../contracts/proposed/work-hold-observation.md)

Remote CI, release manifest generation, a live AQ read and a manual screen-reader session were unavailable or unrun here. Chromium accessibility-tree and axe results cover the automated accessibility checks.
