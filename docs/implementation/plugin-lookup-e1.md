# E1 lookup acceptance and paired verification

The standard Playwright suite now includes `tests/plugin-lookup.spec.ts` in the
`plugin-lookup` project. It launches `tests/support/lookup-server.mjs` on loopback
port 4180 and serves the real runtime module outside app code. The listener uses
existing labelled dashboard protocol handlers for general reads and a deterministic
HTTP command fixture. It does not authenticate a real Owner, run a plugin child,
or prove server authorization. The Viewer 403 is a controlled response. S3 owns
those server checks. No browser request interception or production login is used.

From a clean dashboard checkout (Node 24+, pinned pnpm 10.34.5):

```sh
pnpm install --frozen-lockfile --store-dir /tmp/aq-pnpm-store
pnpm test src/plugins
pnpm typecheck
pnpm exec playwright test tests/plugin-lookup.spec.ts --list
pnpm exec playwright test tests/plugin-lookup.spec.ts --workers=1 --output=/tmp/aq-e1-playwright
```

CI already installs Chromium and runs the standard suite. `PW_LOOKUP_PORT` can
select another fixture port. The eight cases cover 1440px and 390px independently:
Owner success, 503 then success, persistent 503 with exactly one replay, and Viewer
403. All include a throwing neighbor and an unsupported host version (never
imported). Shared assertions in `tests/support/lookup-flow.ts` check discovery,
actual module request, project/key/header, exact request count, keyboard opening,
focus wrap, Escape, plugin close/focus return, response text and shell health.
Success closes the dialog through the module's Open lookup page button, navigates
to `/aq/plugins/example/lookup/AQ-23`, hard reloads, checks `Subpath: AQ-23`, and
uses plugin nav and the Work exit. Captures are attached to each test's output.
These are new explicit intents on every test run; retry within one intent keeps
the identical key, project and input.

## Pair the delivered dashboard and S3 server checkouts

Use only a disposable loopback listener and database. The server checkout is an
operator input, not a dependency of the dashboard tests. The S3 package must be
its delivered `example` v1.0.0, aq.plugin/1, with only `ext.example.lookup` exposed,
`dashboard/index.js`, host_api 1 and the exact AQ-23 outcome in
`tests/fixtures/example/contract.json`. No registry publication is involved.

One setup/run/cleanup sequence:

1. In the **S3 server checkout**, follow its disposable listener/database setup to
   create a fresh database and vault, a test repository/graph workspace, and one
   enabled project binding. Use S3's fixture graph/runtime configuration, not an
   existing operator installation. Set the human listener to loopback and the
   dashboard path base to `/aq`. Keep the resulting database name, vault path,
   project UUID and Owner session. This step uses S3's setup because dashboard
   code cannot create a valid graph workspace or invent a server vault schema.
2. In this dashboard checkout, build a production bundle for that same base:

   ```sh
   pnpm typecheck
   pnpm exec vite build --base /aq/ --outDir /tmp/aq-e1-paired-dist --emptyOutDir
   node scripts/check-bundle.mjs /tmp/aq-e1-paired-dist
   node scripts/bundle-manifest.mjs /tmp/aq-e1-paired-dist
   ```

   Manifest generation requires a real Git checkout. Set `AQ_DASHBOARD_DIR` to
   `/tmp/aq-e1-paired-dist` when launching AQ. Never build with mock mode or
   `VITE_FIXTURE_BUILD` for this run.
3. Stage S3's package in the disposable plugins directory, retaining its real
   manifest, contracts and executable. The following variables are absolute
   paths to the two delivered checkouts/package and the **fresh** staging folder:

   ```sh
   mkdir -p "$E1_DISPOSABLE_PLUGINS"
   cp -a "$S3_EXAMPLE_PACKAGE" "$E1_DISPOSABLE_PLUGINS/example"
   cp "$E1_DASHBOARD/tests/fixtures/example/dashboard/index.js" \
     "$E1_DISPOSABLE_PLUGINS/example/dashboard/index.js"
   ```

   Set `[server].plugins_dir` in the disposable vault configuration to
   `$E1_DISPOSABLE_PLUGINS`. Restart to discover the package. From the server
   checkout launch it using the database/vault prepared in step 1:

   ```sh
   export CARGO_TARGET_DIR=/tmp/aq-target
   AQ_DASHBOARD_DIR=/tmp/aq-e1-paired-dist \
     cargo run -p aq-server -- serve --vault "$E1_DISPOSABLE_VAULT"
   ```

   Keep `DATABASE_URL` pointing at that disposable database. In the dashboard's
   Settings verify the saved test project binding is enabled. Sign in as its
   Owner using S3's local test authentication. If authentication needs persisted
   browser state, save Playwright storage state outside the checkout, e.g.
   `/tmp/aq-e1-owner.json`. This file is private and must not be committed.
4. In the dashboard checkout, run the same shared browser assertions without
   interception:

   ```sh
   export AQ_LIVE_URL=http://127.0.0.1:8080/aq/
   export AQ_PLUGIN_DISPOSABLE=1
   export AQ_PLUGIN_PROJECT_ID="$E1_BOUND_PROJECT_UUID"
   # Only if needed for this disposable listener:
   export AQ_PLUGIN_STORAGE_STATE=/tmp/aq-e1-owner.json
   pnpm exec playwright test --config playwright.live.config.ts \
     tests/live/plugin-lookup.spec.ts --output=/tmp/aq-e1-paired-playwright
   ```

   The URL must include `/aq/`. Both viewports run the shared successful lookup,
   exact request/header assertions and nested reload. Missing project, fixture,
   sign-in, wrong version or unsupported host fails clearly, never skips or falls
   back to the HTTP simulation. Simulated unknown/Viewer/neighbor variants belong
   to the standard suite; this live suite does not manufacture them.
5. Review the desktop and phone PNG attachments from both suites. Stop the
   disposable server, drop **only** the database created in step 1 using S3's
   cleanup instructions, and remove the staging folder, disposable vault, saved
   Owner state and `/tmp/aq-e1-paired-*` outputs when evidence has been retained.
   No package is installed in a production host.

## Execution record and visual handoff

Worker results are recorded below; fixture, paired and discovery results are
separate. Never interpret `--list`, unit tests or an HTTP probe as a browser pass.

Reference: `docs/design/02-work-explorer-v3.png`, manifest Work entry and product
design section 4. Delivered visual subset: the existing Work header's plugin
action, host dialog, plugin nav/page and mobile exit. No production page/CSS
changes. Full Work and graph design acceptance is outside this test increment.
Desktop/phone captures are generated by the cases; browser execution, image
inspection and compiled-listener visual review remain pending wherever Chromium
or the paired listener is unavailable. The operator must review readable labels,
unclipped controls/focus, dialog exits, phone More navigation and horizontal
reflow on this exact checkout before claiming visual acceptance.

Worker checks (2026-12-16):

| Exact command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile --store-dir /tmp/aq-pnpm-store` | Passed with pnpm 10.34.5 and Node 24.11.0. |
| `pnpm test src/plugins` | Passed: 5 files, 41 tests. |
| `pnpm test src/plugins/lookupFixture.test.ts` | Passed: 4 tests, including the shared contract after its addition. |
| `pnpm typecheck` | Passed. |
| `pnpm exec playwright test tests/plugin-lookup.spec.ts --list` | Discovered 8 fixture browser cases. |
| `pnpm exec playwright test --list` | Discovered 657 cases in 92 files; live/visual/workspace/release exclusions preserved. |
| `AQ_LIVE_URL=http://127.0.0.1:8080/aq/ pnpm exec playwright test --config playwright.live.config.ts tests/live/plugin-lookup.spec.ts --list` | Discovered 2 paired cases; no listener contacted and no live execution claimed. |
| `pnpm exec playwright test tests/plugin-lookup.spec.ts --workers=1 --max-failures=1 --output=/tmp/aq-e1-playwright` | Failed at browser launch: Chromium executable missing. 1 launch failure, 7 cases did not run; zero browser scenarios completed, zero screenshots. |
| `node tests/support/lookup-server.mjs` followed by `node tests/support/lookup-http-check.mjs` | Passed the HTTP-only fixture smoke: bootstrap/current capabilities, projects, nonempty tasks, discovery, exact module bytes, nested SPA fallback, controlled same-key replay, Viewer refusal. Simulation only. |
| `pnpm exec vite build --outDir /tmp/aq-e1-dist && node scripts/check-bundle.mjs /tmp/aq-e1-dist && node scripts/bundle-manifest.mjs /tmp/aq-e1-dist` | Vite production build and bundle exclusion scan passed; final manifest step failed because the sandbox has no Git metadata (`git rev-parse HEAD`). |
| `pnpm exec tsc -b && pnpm exec vite build --base /aq/ --outDir /tmp/aq-e1-base-dist --emptyOutDir > /tmp/aq-e1-base-build.log && node scripts/check-bundle.mjs /tmp/aq-e1-base-dist` | Passed: typecheck, subpath production build, fixture exclusion scan. Existing large-chunk warning only. |

Production bundle scanning also forbids the new fixture title and neighbor marker.
No production source/component/CSS was changed. All generated bundles and browser
artifacts stayed under `/tmp`. The live suite was only discovered; no disposable
AQ listener/database was available. Browser assertions and actual desktop/phone
capture review remain assigned to CI/operator on this exact checkout as specified
in the ticket. No full-page visual acceptance or paired-server pass is claimed.
