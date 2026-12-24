# Dashboard sandbox environment

PR description: add the opt-in `dashboard-postgres17-chromium` environment for
Dashboard tasks requesting `postgres` and `chromium`. It provides PostgreSQL
17.12, Node 24.11.0, pnpm 10.34.5, and Playwright 1.64.1's Chromium 156.0.8078.4
(revision 1248), including the headless shell, FFmpeg, fonts and shared libraries.
Archives and the PGDG signing key are SHA-256 verified before use; APT packages
have exact version pins and are verified against signed repository metadata.
No Dashboard application code, production settings, credentials or project
binding is changed.

The supervisor should add `dashboard-postgres17-chromium@<admitted version>` to
the Dashboard project binding after merge. **Admitted version: pending.** The
2026-12-24 environment build request returned `no_base_template` / `not_applied`:
"no AQ base template is admitted yet, so there is nothing to build on". No
version or image digest was issued. Once a base template is admitted, run
`aq environment try dashboard-postgres17-chromium` and record its returned version
in the PR description before binding it. A version must come from AQ admission;
the recipe name or an invented `v1` is not an admitted version.

The base already provides the Rust toolchain needed by aq-server:
`rustc --version` returned `rustc 1.96.1 (31fca3adb 2026-06-26)` and
`cargo --version` returned `cargo 1.96.1 (356927216 2026-06-26)` in this sandbox.
These match aq-server's `rust-toolchain.toml` at
`92694834c23f290577aed3ceccf358797144c8ae`, quoted by the owner in task comment
`124e2ed0-7ce8-4ae9-955d-1c29ead89fe2`. The recipe checks these versions on the
worker's fixed PATH and installs the C compiler, pkg-config and OpenSSL headers;
it does not install rustup. Building aq-server itself was not checked: that
source tree is not part of this Dashboard checkout.

The recipe follows the owner's quoted `postgres17-canary` and
`postgres17-terminal-test` conventions: `default: false`, service tags, and one
shell command per Install/Check list item. PostgreSQL commands resolve on
`/usr/local/bin:/usr/bin:/bin`; installation creates no default database cluster.
Checks invoke `initdb` as agent uid 10002, inspect `PG_VERSION`, and verify the
Node, pnpm, Rust and Playwright versions. A one-page Chromium screenshot and a
headless API launch exercise both explicit browser configuration and the agent's
default browser-cache symlink. Temporary smoke data is removed on exit.

The build request and agent checks still need to run on an admitted AQ builder.
This editing sandbox maps only uid/gid 0 and `/usr/sbin/runuser -u agent -- id`
fails with `cannot set groups: Operation not permitted`; it cannot prove
agent-user `initdb` execution locally. Do not interpret local root browser smoke
evidence as proof of those agent-user checks.

AQ supplied `base`, `head` and frozen `main` at
`eeae196f790b7c00147ffaad1d3584881b684397`; `main` is already an ancestor of
`head`. No merge was prepared and no unresolved paths were supplied. AQ must
refresh main and integrate any subsequent changes before publication. No commits
or pushes were made in this sandbox.

## Local verification

Application checks ran in `/tmp/aq-dashboard-check` to keep build output and
browser traces out of the retained workspace; the dependency store is also under
`/tmp`. The environment's complete
Install/Check sequence has **not** passed builder admission.

- Recipe verification: all 15 commands pass `sh -n` (including nested shell
  commands), all seven SHA-256 pins match downloaded bytes, package.json and
  browsers.json versions match, and whitespace checks pass.
- `pnpm install --frozen-lockfile --store-dir /tmp/aq-pnpm-store`: passed.
- `pnpm lint` and `pnpm typecheck`: passed.
- `pnpm test`: exit 1; 2,467 passed, 10 skipped, one failed across 217 files.
  `src/features/agents/swarm/SwarmPane.test.tsx:188`, "the last known agent is
  dropped after the hold polls without it", hit the existing 15-second timeout.
  After other checks finished,
  `pnpm test src/features/agents/swarm/SwarmPane.test.tsx -t 'the last known agent is dropped after the hold polls without it'`
  passed (one selected test, 24 skipped, 8.40 seconds overall). The original
  full-suite result remains a failed run.
- `node --test scripts/check-e2e-shards.test.mjs`: 17 passed.
- `GIT_DIR=/tmp/aq-environment-review/.git GIT_WORK_TREE=/tmp/aq-dashboard-check pnpm build`:
  passed, including the no-mock bundle check and 116-file manifest. The initial
  build without supplied Git metadata failed only at manifest provenance.
- `CI=true LD_LIBRARY_PATH=/tmp/aq-browser-libs/usr/lib/x86_64-linux-gnu:/tmp/aq-browser-libs/lib/x86_64-linux-gnu PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-local-browser pnpm test:e2e --workers=2 --reporter=line`:
  stopped after repeated failures in unchanged tests; exit 130, 18 failed,
  1 interrupted, 2 skipped and 647 not run. The first failure was
  `tests/agents-drawers.spec.ts:21`, waiting for fixture terminal output while
  the page still displayed "Loading this session…". Full browser CI and the
  subsequent scoped-playbook CI step are not verified green.
  A subsequent isolated run of `tests/agents-drawers.spec.ts` also failed
  (two tests, exit 1). Its browser log exposed a local extraction issue:
  `Fontconfig error: Cannot load default config file`, followed by a fatal Skia
  font-manager error. This is not evidence of an application regression.
- With a temporary fontconfig file pointing to the extracted fonts,
  `CI=true FONTCONFIG_FILE=/tmp/aq-browser-fonts.conf LD_LIBRARY_PATH=/tmp/aq-browser-libs/usr/lib/x86_64-linux-gnu:/tmp/aq-browser-libs/lib/x86_64-linux-gnu PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-local-browser pnpm test:e2e tests/agents-drawers.spec.ts --workers=1 --reporter=line`:
  passed, two tests (desktop and phone) in 31 seconds. The recipe uses normal APT
  installation of fontconfig/fonts, so it does not need temporary font paths.
  No full browser-suite rerun or green hosted CI result is claimed.

For the local smoke, checksum-verified browser archives and signed-APT library
packages were extracted under `/tmp`, without changing the recipe's agent-user
requirements. This command passed and produced a valid 800×600 PNG:

```sh
LD_LIBRARY_PATH=/tmp/aq-browser-libs/usr/lib/x86_64-linux-gnu:/tmp/aq-browser-libs/lib/x86_64-linux-gnu \
PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-local-browser \
node /tmp/aq-playwright-core/cli.js screenshot --browser chromium --viewport-size=800,600 \
  'data:text/html,<title>Dashboard environment smoke</title><h1>Chromium ready</h1>' \
  /tmp/aq-dashboard-smoke.png
```

The extracted PostgreSQL server and `initdb` both reported 17.12. The exact
fixed-PATH Node/pnpm/Rust/compiler/OpenSSL assertion from the recipe also passed
as the editing sandbox's current user. Neither substitutes for `initdb` or
Chromium running as agent on the admitted image. Hosted CI remains pending AQ
publication; local browser failures must remain visible in that handoff.
