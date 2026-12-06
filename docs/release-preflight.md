# Dashboard release preflight

HTTP health, database readiness, worker connections and the manifest checksums do not show whether a bundle
can read what the server sends. On 2026-12-05 dashboard 1f3c5c9f passed all of them, then every route showed
"Dashboard update required": the server's `human-provider-accounts-2` inventory carries a numeric `revision`
(`null` when nothing is configured), and the client's adapter and hand-written fixtures expected a string.

The release check loads the bundle in a real browser against the target AQ server's real API reads and checks
the routes users land on. Run it on the candidate before switching bundles, and again on the live bundle after
the switch.

## What it checks

`tests/release/routes.spec.ts`, run by `scripts/release-preflight.mjs` with `playwright.release.config.ts`:

| Route | Checks, after the route's reads settle |
| --- | --- |
| `/overview` | Overview heading, the four work counts and Work in motion render; the session stays Connected (no "Dashboard update required" or other gate). |
| `/settings?tab=providers` | The provider inventory the target returns: for an empty inventory the "No provider accounts configured." state; otherwise one row per account and a visible Reload control for every credential profile, row by row. Reload is never clicked. |
| `/results/<id>/revisions/<revision>` | The configured existing result renders as the selected result and carries an `http(s)` preview link (matching `--preview-prefix` when given). |

- Candidate mode (`--bundle <dir>`): every file of the candidate is checked against its manifest digest, then the
  browser is served the candidate's `index.html` and assets from disk. All `/api`, `/healthz` and `/readyz`
  requests still go to the target.
- Live mode (`--live`): the bundle the target serves. With `--expect-digest`, its `dashboard-manifest.json`
  must have that digest; the server's own `product.dashboard_digest` must match what it serves.
- Read-only: only `GET`/`HEAD` requests leave the browser. Any other request is blocked before it reaches the
  server and fails the check; WebSockets are refused. The check cannot reload credentials, approve owner
  decisions or change state.
- Output: each failure is one line naming the route, a bounded reason, the server version and origin, and the
  bundle revision and digest, for example
  `/settings?tab=providers: Providers tab did not render; page shows "Dashboard update required" (server 0.1.0 at https://aq.example; bundle candidate 1f3c5c9f… (sha256:5e34382f8123))`.
  Failures name rows by position, never by account. Traces, screenshots, videos and page snapshots are off, so
  provider references are not written to logs or `test-results/`.

## Release command

```sh
pnpm build                       # or the release workflow's official build
pnpm exec playwright install chromium

# Before the switch: the candidate against the target's API.
pnpm release:preflight --target https://aq.example --bundle dist --result <result id>/<revision>

# After the switch: the live bundle, pinned to the released manifest digest
# (dashboard_digest in aq-dashboard-vX.Y.Z.tar.gz.release.json).
pnpm release:preflight --target https://aq.example --live --expect-digest sha256:<hex> --result <result id>/<revision>
```

| Option | Environment | Meaning |
| --- | --- | --- |
| `--target <origin>` | `AQ_RELEASE_TARGET_URL` | The AQ human listener (origin only). |
| `--bundle <dir>` / `--live` | | Candidate before the switch, or the served bundle after it. |
| `--result <id>/<revision>` | `AQ_RELEASE_RESULT` | An existing result whose summary has a preview link. Required unless `--no-result`. |
| `--preview-prefix <url>` | `AQ_RELEASE_PREVIEW_PREFIX` | Optional: the preview link must start with this. |
| `--expect-digest sha256:<hex>` | `AQ_RELEASE_EXPECT_DIGEST` | Live mode: the manifest digest that must be served. |
| `--headers-file <json>` | `AQ_RELEASE_HEADERS_FILE` | Optional extra request headers (for example an access proxy), JSON object. Never logged. |
| `--storage-state <json>` | `AQ_RELEASE_STORAGE_STATE` | Optional Playwright storage state for a signed-in browser. |

The command exits 0 only when every route passes and prints `release-preflight: FAILED …; do not switch to this
bundle` otherwise.

## Release path

`.github/workflows/release.yml` runs the candidate preflight after building the official manifest and archive
and before `gh release create`. A failed preflight stops the job: no archive, digest or release record is
published, so aq-server cannot pin it (`scripts/check-dashboard-candidate.py` there) and the previous bundle keeps
serving. Configure the target in the repository:

- variable `AQ_RELEASE_TARGET_URL` (required; the release fails closed without it),
- variable `AQ_RELEASE_RESULT` (required unless the workflow is changed to pass `--no-result`),
- variable `AQ_RELEASE_PREVIEW_PREFIX` (optional),
- secret `AQ_RELEASE_TARGET_HEADERS` (optional JSON headers, written to a private temp file).

The target must be reachable from the release runner. After the server image with the new pin is deployed, run
the live command above; if it fails, redeploy the previous image.

## Fixture target

Without an installation, `--fixture empty|seeded` starts `tests/release/fixture-target.mjs`, a labelled stand-in
for the target. Its API bodies are checked-in server artifacts, not hand-written mocks: dashboard-read-1 router
fixtures (`contracts/live/fixtures`), the provider inventory as serialized by aq-server's own `serde` code
(`contracts/live/provider-accounts`) and the pinned results-feedback protocol. `--deployed <dir>` is the bundle it
serves as the current deployment (defaults to the candidate).

```sh
pnpm release:preflight --fixture seeded --bundle dist
pnpm release:preflight --fixture empty --bundle dist
```

Evidence of 2026-12-05 against this fixture target (bundles built from 1f3c5c9f, and from 1f3c5c9f with PR 167):

| Candidate | Inventory | Result |
| --- | --- | --- |
| 1f3c5c9f | seeded, empty | 3 failed: every route shows "Dashboard update required", although its 94 manifest digests verify and `/healthz`, `/readyz` answer 200 |
| 1f3c5c9f + PR 167 | seeded | 3 passed: 2 accounts, 3 profile Reload controls, selected result with its preview link |
| 1f3c5c9f + PR 167 | empty | 3 passed: "No provider accounts configured." |
