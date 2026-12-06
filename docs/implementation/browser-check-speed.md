# Required browser check timing

Task: `f38f1afc-6173-57ca-8147-7afcea1ed9fa`. The retained workspace starts
from task commit `149e9924997a29388a957817610d4e992c6be179`, into which AQ
cleanly merged main `79438e65bee52118d7caf838cab7c342adc2cf44`; the sandbox has
no Git metadata. Its `src/`, `tests/`, `contracts/`, Playwright/Vite
configuration and lockfile are byte-identical to that main, so both benchmark
variants measure main's current suite (507 tests in 79 files). No browser or accessibility
assertion, timeout, skip, retry or trace setting is changed.

## Existing evidence and bounded candidate

The task supplies seven successful main runs: `46369363901`, `46358604317`,
`46344257687`, `46334645684`, `46329897339`, `46327350546`, `46322922141`.
Their medians are 1 second queued, 788 seconds in the browser job, and
729 seconds in its Playwright step. Playwright therefore accounts for 92.5%
of the job; splitting other checks cannot address this wait. The difference
between the supplied medians is 59 seconds, an approximate setup/other-work
allowance, not a measured per-run setup distribution. The historical browser
job consumes 13.13 runner-minutes at its median duration.

The owner's PR #167 example, run `47576463092`, attempt 1, passed 504 tests,
skipped two, and failed the native beforeunload warning in
`providers-settings.spec.ts`. The complete hosted suite took 12.4 minutes.
The owner reports 12/12 isolated passes on the same commit, with trace artifact
`15957511398` showing an actual lost draft during the full run. This is evidence
for isolating/reporting the failure, not permission to remove the warning
assertion or add automatic retries. Neither assertion nor retries change here.
The hosted run/artifact figures are supplied evidence, not re-downloaded or
independently reproduced measurements.

Read-only GitHub REST queries during this attempt found all 30 most recent runs
completed, with no ongoing candidate run to reuse. Reused
[job metadata](evidence/browser-check-speed/hosted-jobs.json) independently shows
latest main run `47581527896` (commit `79438e65...`) took 825 seconds / 13.75
runner-minutes in its browser job, including 761 seconds in `pnpm test:e2e`.
Its typecheck/unit/build job passed independently in 193 seconds. PR #167
attempt 1's failed browser job took 784 seconds / 13.07 runner-minutes.
These are complete job durations, whereas the owner's 12.4-minute figure
describes the suite. Job-log downloads returned HTTP 403; no privileged log or
artifact access was attempted. Metadata queries:

```sh
curl -fsSL 'https://api.github.com/repos/aq-platform/aq-dashboard/actions/runs?per_page=30'
curl -fsSL https://api.github.com/repos/aq-platform/aq-dashboard/actions/runs/47581527896/jobs
curl -fsSL https://api.github.com/repos/aq-platform/aq-dashboard/actions/runs/47576463092/attempts/1/jobs
```

The retained candidate splits the existing suite into two Playwright shards,
with `fail-fast: false` and separate dev servers, browser processes and artifacts.
The existing `fullyParallel: true` setting means Playwright balances individual
tests, including those in a slow file, across the shards; no file or test is
excluded. Each test retains its normal isolated browser context. Each job still
pays installation and server setup costs. Failure traces retain the existing
`retain-on-failure` setting and upload on job failure, under shard-specific names.

The exact required name, **Browser checks (Playwright + axe)**, belongs to a
separate gate with `needs: e2e-shard` and `if: always()`. Success requires a
successful matrix result, both JSON reports, matching full listings, the correct
shard identities, and exactly one acceptable result for every listed test.
Failed, flaky, interrupted, missing, empty or duplicated work fails closed.
Intentional skips remain visible and accepted; unexecuted work is rejected.
The gate also reports test counts, per-shard Playwright seconds and summed
Playwright runner-minutes, explicitly excluding other job costs.

The `check` job has no dependency on browser jobs and retains its original
`pnpm typecheck`, `pnpm test` and `pnpm build` commands. `pnpm test:e2e` still
runs the complete browser suite independently; `--shard=1/2` or `--shard=2/2`
runs an individual shard. GitHub's failed-jobs rerun can repeat a failed shard
and the gate while retaining the other successful shard's same-run artifact.

## Local measurement method

No benchmark reports from the preceding attempts survived; only their
workflow, gate, gate tests and these documents were recovered (task patches
`149e9924`, then `2d3292c`). The baseline and both shards were therefore all
measured in one later attempt, sequentially on the same sandbox.

The runner is a Debian 12 docker-local sandbox, Node 24.11.0, pnpm 10.34.5,
Playwright 1.64.1, Chromium 156.0.8078.4, 6 GiB RAM and a two-CPU cgroup quota.
It exposes 24 CPUs to Node, which would otherwise select 12 workers despite
that quota. All three measurements explicitly select **two workers** for a
controlled comparison; the workflow's existing worker-selection behavior is
unchanged. This is not a benchmark of GitHub's exact runner image or default
worker count.

Dependencies use the frozen lockfile and `/tmp/aq-pnpm-store`; browsers,
logs, JSON run reports, traces, dependency files and caches stay under `/tmp`.
The normal `playwright install --with-deps chromium` failed because apt cannot
switch users or write its cache inside this sandbox. Chromium was downloaded
with `playwright install chromium`; its Debian 12 shared libraries and
`fonts-liberation` were fetched with `apt-get --download-only` into `/tmp`,
extracted with `dpkg -x` and supplied through `LD_LIBRARY_PATH`, with a
`FONTCONFIG_FILE` naming only the Liberation fonts. Without a font
configuration every page crashed. The same runtime is used for every
measurement; it is not GitHub's runner image, so local times are compared
with each other, not used as hosted predictions.

Each command uses `CI=1` and a new Vite mock server, without reusing a running
server. Dependencies and the Vite cache are shared across the sequential
commands. The baseline runs first, so cold dependency optimization can favor
the later shards. No unrelated build or unit suite runs alongside measurements.
Two simultaneous two-worker shards would compete for this sandbox's two CPUs,
so shards run **sequentially on the same runner**. Each shard's elapsed time
and their sum are measured. Their maximum is only an estimate of the browser
stage on two independently available comparable runners; it excludes scheduling
skew, duplicated CI setup, artifact operations and gate time. No concurrent
hosted end-to-end speedup or billing reduction is claimed.

Commands from `/aq/work` (environment prefix on every measured command):

```sh
pnpm install --frozen-lockfile --store-dir /tmp/aq-pnpm-store
PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright pnpm exec playwright install chromium
CI=1 pnpm exec playwright test --list --reporter=json > /tmp/aq-browser-benchmark/expected.json

export CI=1 PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright FONTCONFIG_FILE=/tmp/aq-fonts.conf LD_LIBRARY_PATH=/tmp/chromelibs/lib/x86_64-linux-gnu:/tmp/chromelibs/usr/lib/x86_64-linux-gnu
PLAYWRIGHT_JSON_OUTPUT_NAME=/tmp/aq-browser-benchmark/baseline/results.json pnpm test:e2e --workers=2 --reporter=list,json --output=/tmp/aq-browser-benchmark/baseline/test-results
PLAYWRIGHT_JSON_OUTPUT_NAME=/tmp/aq-browser-benchmark/shard-1/results.json pnpm test:e2e --workers=2 --reporter=list,json --output=/tmp/aq-browser-benchmark/shard-1/test-results --shard=1/2
PLAYWRIGHT_JSON_OUTPUT_NAME=/tmp/aq-browser-benchmark/shard-2/results.json pnpm test:e2e --workers=2 --reporter=list,json --output=/tmp/aq-browser-benchmark/shard-2/test-results --shard=2/2
```

A Python `subprocess.run` wrapper records each command's exit code and wall
elapsed seconds. Playwright's own JSON `stats.duration` records its elapsed
milliseconds separately. Runner-minutes are elapsed seconds divided by 60;
sharded runner-minutes sum both runners rather than dividing their maximum.
The compact [measurement file](evidence/browser-check-speed/measurements.json)
records completed commands, counts, per-file summed test execution time and the
15 slowest tests. Summed test time overlaps across workers and must not be
confused with command wall time. Its SHA-256 identifies sorted relative paths
and bytes (NUL-separated) of `src/`, `tests/`, `contracts/`, `package.json`,
`pnpm-lock.yaml`, `playwright.config.ts` and `vite.config.ts`.

## Results (same code, same runner, two workers each)

| Run | Exit | Elapsed s | Runner-min | Tests | Passed | Skipped | Failed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline, whole suite | 1 | 2298.3 | 38.31 | 507 | 487 | 2 | 18 |
| Candidate shard 1/2 | 1 | 1076.8 | 17.95 | 254 | 253 | 0 | 1 |
| Candidate shard 2/2 | 1 | 1137.2 | 18.95 | 253 | 247 | 2 | 4 |
| Candidate, both shards | | max 1137.2 | 36.90 | 507 | 500 | 2 | 5 |

Shard time is wall time per shard; the candidate's elapsed browser stage on two
independent runners is the slower shard, **1137 s versus 2298 s (-50.5%)**.
Summed runner time for Playwright fell slightly (36.90 versus 38.31 minutes)
because fewer tests hit contention timeouts. Neither figure includes per-job
setup, which sharding duplicates (see the hosted projection below).

The shards together reported each of the 507 listed tests exactly once. No
test failed only in the shards. Five tests failed in both variants and are
environment-specific: text-width and row-height limits that depend on the
fonts (`overview-attention.spec.ts:27` desktop, `results-qa-fixes.spec.ts:69`
phone), and swarm terminal/fixture waits that exceed 5 s on two loaded CPUs
(`swarm-layout.spec.ts:8` 1440, `swarm-layout.spec.ts:55`,
`swarm.spec.ts:152` phone-390). The baseline had 13 further timeouts of the
same kind in `swarm*`, `work-parity-p1`, `work-graph-controls` and
`work-rerun-fixes`. All of these pass on hosted main run `47581527896`, so they
are not code regressions. Because of them, every local run exited 1. This
shows that the gate reports such failures; it is not a green local suite.

The slowest files (summed test seconds, baseline) are
`intelligence-structure` 390, `work-parity-p1` 285, `swarm-demo` 230,
`inspection` 166 and `swarm` 158. The largest file takes 8.6% of the summed
time. With `fullyParallel: true`, the shards split individual tests, so no
single file dominates either shard. Per-test timings are in the
[measurement file](evidence/browser-check-speed/measurements.json).

### Gate checked against the real shard reports

`scripts/check-e2e-shards.mjs` was run on the two real local reports and on
broken copies of them. In every case it exited 1:

- real reports, `--needs-result success`: 507 of 507 reported, failed on the five failures above;
- `--needs-result failure` and `cancelled`: failed on the job result as well;
- shard 2 artifact absent: 254 of 507, missing listing/results, unrun tests named;
- shard 1 `results.json` absent: 253 of 507, missing results;
- shard 1's report uploaded as shard 2: wrong shard identity and duplicated tests.

The green path is covered only by the 17 unit tests in
`scripts/check-e2e-shards.test.mjs`, which also run inside the gate job, because
this sandbox cannot produce an all-green real run.

### Hosted projection

Main run `47581527896` spent 761 s in `pnpm test:e2e` and 64 s on the rest of the
browser job. Applying the measured slower-shard ratio (1137.2 / 2298.3 = 0.495)
gives about 377 s of Playwright and roughly 441 s per shard job. The gate job
(checkout, Node, artifact download, 17 unit tests, gate) is estimated at
20-40 s. The resulting browser stage is about **460-480 s instead of 825 s
(-42 to -44%)**. Its cost is about **15.0-15.4 runner-minutes instead of 13.75
(+9 to +12%)**, because install and browser setup are paid twice. With
per-job billing rounded up, 14 billed minutes become about 17 (8 + 8 + 1).
The repository's run listing is public, so its standard hosted runners are
not billed. A failed shard now reruns about half of the suite instead of
all of it, as in PR #167. These figures are estimates; the candidate's first
hosted PR run measures them directly. Each gate's step summary prints
per-shard test counts and Playwright seconds.

## Decision

Keep the two-shard candidate. It roughly halves the browser stage's elapsed
time (measured -50.5% for Playwright locally, projected about -43% for the
hosted required check) for about +10% runner-minutes. It also introduces no
new failures, preserves every test, assertion and trace setting, and fails
closed on failed, cancelled, missing, partial or duplicated shard work. The
`check` job and the plain `pnpm test:e2e` command still run independently.

Not verified here: a hosted run of the candidate workflow, the `if: always()`
gate's behaviour on an actual GitHub cancellation, and the "Re-run failed jobs"
path reusing the successful shard's artifact. These depend on GitHub Actions
and are checked by the PR's own CI.
