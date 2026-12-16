# Plugin dashboard D2 handoff

D2 mounts the D1 runtime for the signed-in shell lifetime. Discovery still waits
for D1's two animation frames. Work renders plugin actions alongside Create task;
plugin content runs inside D1's boundary in a native host dialog. The dialog uses
the existing ActionDialog CSS and browser modal focus containment, handles cancel
(Escape), and restores the opener on close. Each plugin's name scopes action IDs,
page paths, React keys, notices and optional desktop/phone navigation entries.
Plugin pages match the longest local segment prefix and receive the remainder,
current scope and project label. The router uses Vite's configured base; the host
adapter supplies that base once for discovery, commands and navigation.

Changed sources: `src/plugins/PluginShell.tsx`, `src/app/{App,Shell,ShellHeader,
ShellNavigation,routes}.tsx`, `src/features/work/{index.tsx,WorkWorkspace.module.css}`.
Test support: `src/plugins/PluginShell.test.tsx`, `src/test/renderApp.tsx`,
`src/mocks/handlers.ts`, `tests/plugin-dashboard.spec.ts`,
`tests/support/plugin-module.js`, `playwright.config.ts`.
The default mock discovery is an older-server 404; module fixtures stay in tests.
No server integration or E1 cross-project command scenario is claimed.

## Local checks

- `pnpm install --frozen-lockfile --store-dir /tmp/pnpm-store`: passed with pinned pnpm 10.34.5.
- `pnpm test src/plugins src/app/navigation.test.tsx src/app/Shell.test.tsx src/features/work/Work.test.tsx`:
  105 passed, 3 existing skips. jsdom emits its existing canvas warning. Tests cover
  shell-before-discovery, live project/null contexts, close and cancel focus return,
  existing Work controls, optional nav, equal paths/IDs in peers, nested page context,
  root and `/aq` routing, simulated remount/refresh, dismissal, failure isolation,
  and old-server behavior. D1 tests retain scheduler/remount/containment coverage.
- `pnpm test src/plugins/PluginShell.test.tsx`: final dialog integration rerun, 8 passed.
- `pnpm typecheck`: passed, including test and Playwright TypeScript projects.
- `pnpm build`: TypeScript, Vite production compilation and mock-exclusion check
  passed; final provenance-manifest step failed because this runner has no `.git`
  (`git rev-parse HEAD`). No fabricated provenance or temporary repository was used.
- `pnpm exec vite build --outDir /tmp/aq-dashboard-dist`: production compilation passed.
- `node scripts/check-bundle.mjs /tmp/aq-dashboard-dist`: passed; no mocks or fixtures.
- `pnpm exec playwright test tests/plugin-dashboard.spec.ts --list`: discovers 24
  cases (root and `/aq`, each at 1440, 390 and 320 pixels).
- `pnpm exec playwright test tests/plugin-dashboard.spec.ts --workers=1 --max-failures=1 --output=/tmp/aq-plugin-playwright`:
  failed at browser launch: Chromium executable absent. No browser scenario passed;
  23 cases did not run. No browser was downloaded, per runner instructions.

## Browser and visual review pending with the operator

Run on this exact checkout with CI's installed Chromium:

```sh
pnpm exec playwright test tests/plugin-dashboard.spec.ts --workers=2 --output=/tmp/aq-plugin-playwright
```

The standard config includes both the existing root server and a second Vite
server at `/aq/`, and runs the new cases in both projects. Discovery uses an
explicitly labelled fetch fixture because MSW owns the existing API responses;
runtime module imports use same-origin HTTP fixtures and the real loader.
Expected scenarios: shell paint before held discovery; current/null project;
modal Tab/Shift+Tab containment, Escape, close and focus return; existing Create
task/Gantt/List/search; one dismissible upgrade notice with no unsupported import;
direct entry, refresh and navigation to nested pages; equal local paths and IDs
in peers; hidden nav; phone More navigation and exit; named import/partial-register/
action/page failures with healthy peers and shell still usable; clean discovery 404.
Axe checks and horizontal overflow checks accompany visible browser states.

Reference inspected: `docs/design/02-work-explorer-v3.png`, design manifest,
visual acceptance guide, and product design sections 3–4. Delivered visual subset:
Work header extensions, house modal, plugin page header and navigation/notices.
Work filters, Gantt, inspector and existing actions retain their current composition.
Plugin actions wrap only when installed; empty discovery keeps the prior layout.
Captures are produced by tests as `plugin-{dialog,work,page,failure}-{width}.png`
under the Playwright output directory; phone screenshots are viewport captures.
No desktop or phone capture could be produced or reviewed locally, and no served
production bundle visual acceptance is claimed. Operator review must check those
captures for readable text, unclipped controls, focus and visible phone exits,
and compare the Work subset against the reference. Full visual acceptance stays
open pending that review. The broader approved mock's differences outside this
subset remain outside D2.

## Browser-gate retry (2026-12-16)

The retained D2 implementation was reviewed after the required browser gate
failed. Its supplied CI tail contains only the gate's exit code, so it does not
identify a failing scenario. This retry changes only
`tests/plugin-dashboard.spec.ts` and this handoff:

- Preserve the discovery fetch fixture when MSW installs/replaces fetch after
  page init, using the same accessor approach as existing browser fixtures.
- Match both phone More labels (`More` and `More, current section`) and leave
  an already expanded sheet open. Plugin pages deliberately carry the current
  section cue; the previous exact-name selector could not open their phone nav.
- Assert that dismissing the upgrade notice removes it before capturing Work.

The production shell, slots, dialogs, routes and styling are unchanged.
The source diff was reviewed. This retry does not establish that these defects
were the only cause of the prior CI gate failure.

Retry checks:

- `pnpm install --frozen-lockfile --store-dir /tmp/aq-pnpm-store`: passed, pnpm 10.34.5.
- `pnpm lint`: passed.
- `pnpm typecheck`: passed.
- `pnpm exec vite build --outDir /tmp/aq-dashboard-dist`: passed (existing chunk-size warning).
- `node scripts/check-bundle.mjs /tmp/aq-dashboard-dist`: passed, no mocks or fixtures.
- `pnpm exec playwright test tests/plugin-dashboard.spec.ts --list`: passed, 24 cases.
- `pnpm exec playwright test tests/plugin-dashboard.spec.ts --workers=1 --max-failures=1 --output=/tmp/aq-plugin-playwright`:
  browser launch failed because Chromium is absent; 23 cases did not run.
- Initial `pnpm test src/plugins src/app/navigation.test.tsx src/app/Shell.test.tsx src/features/work/Work.test.tsx`
  run alongside other checks: 38 passed, 70 skipped, two suites failed at the
  shared lazy-route-loading hook's 10s deadline (and subsequent MSW cleanup).
  The single-worker rerun below passed.
- `pnpm test src/plugins src/app/navigation.test.tsx src/app/Shell.test.tsx src/features/work/Work.test.tsx --maxWorkers=1`:
  passed, 6 files, 105 tests passed and 3 existing skips. Existing jsdom canvas
  warnings remain. No hook deadline or cleanup failures on this rerun.

The exact operator browser command and expected scenarios remain those above.
No screenshots were produced or reviewed in this retry; desktop/phone visual
review, native focus containment and browser axe results remain pending. The
reference image, manifest and product design sections 3–4 were reviewed again.
No live server or served production-bundle visual acceptance is claimed.

## Fetch-cycle repair (2026-12-16, second browser-gate retry)

The earlier accessor fixture kept a mutable `inner` fetch. An interceptor such
as MSW captures the previous fetch before assigning its replacement; that previous
fixture then called the replacement again on every non-discovery request. This
formed a cycle before bootstrap could complete. Discovery alone did not expose it.

Changed files in this retry:

- `tests/plugin-dashboard.spec.ts`: use the shared serializable discovery installer.
- `tests/support/plugin-discovery.ts`: capture each wrapper's delegate separately
  when fetch is assigned, preserving held discovery and old-server responses.
- `src/plugins/browserFixtures.test.ts`: reproduce the interceptor retaining the
  previous fetch, verify ordinary bootstrap delegation exactly once at root and
  `/aq`, and verify held discovery and the old-server 404.
- This handoff record.

The regression was run against the previous mutable-delegate implementation:
`pnpm test src/plugins/browserFixtures.test.ts --maxWorkers=1` failed twice with
`Recursive fetch fixture` (root and `/aq`), while its 404 case passed. The helper
was restored to the fixed implementation; the same command then passed all three
cases as part of the focused run below. This is a deterministic reproduction of
a fixture defect, not proof that it explains every failure in the supplied CI
run, whose gate-only log still has no scenario diagnostics.

Checks on the fixed tree:

- `pnpm install --frozen-lockfile --store-dir /tmp/aq-pnpm-store`: passed, pinned pnpm 10.34.5.
- `pnpm test src/plugins src/app/navigation.test.tsx src/app/Shell.test.tsx src/features/work/Work.test.tsx --maxWorkers=1`:
  passed, 7 files, 108 tests passed and 3 existing skips; existing jsdom canvas warnings.
- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `pnpm exec vite build --outDir /tmp/aq-dashboard-dist`: passed; existing chunk-size warning.
- `node scripts/check-bundle.mjs /tmp/aq-dashboard-dist`: passed; no mocks or fixtures.
- `pnpm exec playwright test tests/plugin-dashboard.spec.ts --list`: passed, 24 cases.
- `pnpm exec playwright test tests/plugin-dashboard.spec.ts --workers=1 --max-failures=1 --output=/tmp/aq-plugin-playwright`:
  failed at launch because Chromium is absent; 23 cases did not run. No browser
  scenario, axe result or desktop/phone capture is claimed.

Reviewed the fixture extraction diff and the complete new helper and regression
test. Production sources and layout remain unchanged in this retry. The exact
operator browser command, expected scenarios and pending visual review described
above still apply. Full browser and visual acceptance remains open.
## Host browser verification on 16 December 2026

Chromium ran the plugin suite on the host against the mock Vite server at
both / and /aq/. The combined run of plugin-dashboard.spec.ts and
agents-key-bar.spec.ts passed all 30 cases with two workers. The checks
cover 1440, 390 and 320 px plugin layouts, keyboard focus, navigation,
failure isolation, axe assertions and the older-server discovery 404.
The desktop Work capture shows both actions beside Create task and the
phone capture shows the focused Close control inside the dialog.

The default mock returns an empty plugin list. Returning a 404 on every
page caused Chromium to log an error in the terminal controller test.
The older-server case explicitly serves the 404. Production verification
with installed plugin assets remains a separate integration check.
