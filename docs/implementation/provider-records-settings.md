# Provider records Settings slice

Enable with `VITE_PROVIDER_RECORDS=true` at build time. It is off by default.
The existing Providers and Provider accounts views remain the default. The opt-in
replaces both with one record table, including disabled records and multiple
accounts for the same provider. There is no template editor.

## Published contracts

- AQ Server spec `docs/specs/0022-provider-records-and-harness-bundles.md`, §5,
  read in the authorized read-only checkout at `f054c6f9`.
- Record reads/add/remove and their replay semantics:
  `crates/aq-server/src/provider_records.rs` at that revision. Machine scopes are
  node UUIDs, not the service machine keys in the swarm projection.
- [CLI contract at 5eaa8cf6](https://github.com/aq-platform/aq-server/blob/5eaa8cf6dd5d7b5ead352bbdbb55a21fc7528556/protocol/machine-cli/v1/README.md)
  and its dashboard-read schema were read from the owner's pinned URL. The
  retained server mount predates these additions. No server files were changed.

Additions and removals are staged through the existing shared Settings Save and
leave/reload warning. Successful operations leave the queue individually; a
refusal preserves the remaining edits. An uncertain response locks editing and
permits only replay of the same request and operation ID. No operation lookup
route is invented. A feature-disabled 404 displays an unavailable state.

Subscription setup displays `aq provider login import <provider> --file …`.
Inputs contain record references and machine choices only; no login-file picker,
file reader, credential textarea, source-file field or login-upload call exists.
Local endpoints collect host/port separately for each selected node. The server
remains authoritative for endpoint address restrictions. A confirmed addition
links to Settings Intelligence.

## Uncovered original criteria

1. The live sign-in follow-up below implements per-record verified and refused
   evidence. Live provider qualification and browser review still need the
   corresponding server/browser environment.
2. The published record specification is immutable and has no existing-record
   machine-scope update route. Restriction at creation works. Existing scope
   editing remains unimplemented; removal/re-addition and the machine CLI-update
   endpoint are not substitutes.
5. CLI reports provide coarse pending/installed/failed phases and freshness,
   not byte counts or a confirmed active transfer. Captures show a labelled
   fixture with pending/awaiting-report evidence. They cannot prove the original
   mid-fetch milestone. That criterion remains unmet.

## Prior-attempt visual and check evidence

Reference: shared Settings design in `docs/specs/0002-product-design.md` and
`docs/design/visual-acceptance.md`; the manifest has no separate Settings PNG.
Delivered subset: record table, add form, per-worker endpoint controls, staged
save and leave warning. Deferred: existing-scope editing, validated sign-in,
confirmed mid-transfer evidence and live qualification.

The standard Playwright runner exercises 1440px, 390px and 320px, checks no
horizontal document overflow, runs axe WCAG 2 A/AA and 2.1 A/AA on the table and
open local-endpoint form, tests initial keyboard focus, saves additions and checks
removal/navigation/reload guards. Screenshots were visually reviewed by the
implementing agent. The served bundle is an explicit compiled fixture build:

```sh
VITE_PROVIDER_RECORDS=true VITE_FIXTURE_BUILD=true pnpm exec vite build --mode mock --outDir /tmp/aq-provider-records-fixture --emptyOutDir
pnpm exec vite preview --outDir /tmp/aq-provider-records-fixture --host 127.0.0.1 --port 4178 --strictPort
VITE_PROVIDER_RECORDS=true PLAYWRIGHT_BROWSERS_PATH=/opt/aq-browser/browsers pnpm test:e2e tests/provider-records.spec.ts --output=/tmp/aq-provider-playwright-compiled --workers=2
```

The browser check passed all four tests, with zero axe violations and no document
overflow at all three widths. Captures live outside the retained source tree:
`/tmp/aq-provider-records-{1440,390,320}.png`,
`/tmp/aq-provider-records-viewport-{1440,390,320}.png` and
`/tmp/aq-provider-records-form-{1440,390,320}.png`.
Full-page phone captures can place the fixed bottom navigation within content;
viewport captures provide the actual phone composition.

Focused unit/component command:

```sh
pnpm test src/api/providerRecords.test.ts src/features/settings/ProviderRecords.test.tsx src/features/settings/Providers.test.tsx
```

The focused command passed 20 tests across three files.

Type checking: `pnpm typecheck` passed. Production opt-in build and mock exclusion:

```sh
VITE_PROVIDER_RECORDS=true pnpm exec vite build --outDir /tmp/aq-provider-records-production --emptyOutDir
node scripts/check-bundle.mjs /tmp/aq-provider-records-production
```

Both commands passed. A default production build at
`/tmp/aq-provider-default-production` also built successfully and passed
`node scripts/check-bundle.mjs /tmp/aq-provider-default-production`.

## Prepared main integration (2026-12-23)

AQ supplied prepared merge `d10e02cd55ebd6cf504a82a85e4c4bfca9ad936e`,
which contains supplied main `e53335640fb8a435fe052ef4f860a093dacd9bcb`.
`git -c safe.directory=/aq/git-source --git-dir=/aq/git-source merge-base --is-ancestor main prepared`
exited 0. Mounted history is frozen; this establishes only the supplied main.

Resolved both conflict regions in `src/features/settings/index.tsx`: keep the
opt-in ProviderRecords imports and render `provider_records ? <ProviderRecords /> :
<Providers />`. Main's Providers already groups accounts, so the separate
ProviderAccounts sibling/import was removed. Inspected main's independent mock
handler changes and retained them alongside the scoped provider-record fixture.
Source and test conflict-marker scanning passed; no unresolved paths remain.
No commits, pushes, manual merges, versions or migration changes were made.
AQ owns publication and any later main synchronization.

## Prior prepared-merge attempt checks

- `pnpm typecheck`: passed.
- `VITE_PROVIDER_RECORDS=true pnpm exec vite build --outDir /tmp/aq-provider-records-production --emptyOutDir`:
  passed (chunk-size warning only).
- `node scripts/check-bundle.mjs /tmp/aq-provider-records-production`: passed,
  no mock code or fixtures.
- The initial four-file focused unit run passed nine tests but failed two suites
  during the shared lazy-route beforeAll hook's 10-second deadline (26 skipped).
  No test deadlines were changed.
- `pnpm test src/api/providerRecords.test.ts src/features/settings/ProviderRecords.test.tsx src/features/settings/Providers.test.tsx src/features/settings/ProviderAccounts.test.tsx --maxWorkers=1`:
  passed all 35 tests in four files.
- `VITE_PROVIDER_RECORDS=true PLAYWRIGHT_BROWSERS_PATH=/opt/aq-browser/browsers pnpm test:e2e tests/provider-records.spec.ts --output=/tmp/aq-provider-playwright --workers=2`:
  failed all four tests at browser launch: Chromium executable absent. No browser
  assertions or screenshots ran in this attempt. Earlier visual evidence above
  is historical, not verification of this resolved tree. Browser CI must rerun
  layout, accessibility and interaction checks on the published revision.

At that attempt, original criteria 1, 2 and 5 remained uncovered. Criterion 4 is
unverified on this tree. Requested the owner's versioned server technical handoff
via supervision, keeping the server mount read-only. Hosted CI and live server
qualification remain pending.

## Live sign-in follow-up (2026-12-28)

The authorized read-only server mount is
`5f1710057831f7473a415103ac75776d8c1c54b2`. Its published contract is
`provider-sign-in-1`, documented in `docs/implementation/provider-records.md`
and implemented in `crates/aq-server/src/provider_records/sign_in.rs` and
`crates/aq-login-store/src/sign_in.rs`. The actual state names are `verified`,
`needs_reload` and `unknown`; the public evidence time is `evidence_at_ms`
(the server's stored validation time), with `fresh_until_ms`. List and show
include `server_time_ms` and `sign_in_fresh_for_ms` (1800000).

The page now reads the sign-in object on each `/api/provider-records` record,
without joining the separate account summary. Fresh verified evidence renders
“Sign-in verified”; a typed refusal renders “Needs import” until newer login
material clears the refusal. Missing, unknown, unsupported, malformed, stale or
future evidence remains “Sign-in unverified”. Credential-free endpoints retain
“Not needed”. A failed record refresh retains metadata but removes sign-in
confirmation until a successful read.

Freshness uses the response's server clock and a monotonic client deadline.
The request's start time anchors that deadline conservatively, so network
latency shortens rather than extends freshness. A timer clears acceptance at
expiry even without another read or interaction. Only explicit public metadata
is retained from record responses; unexpected fields and nested credential
material are discarded. The browser still accepts no login bytes or files;
import stays in the CLI. Fixtures contain public synthetic evidence only.

Supplied main `bad16df42f55ec0ffaa21539d90966824ddbfcc8` was cleanly merged
by AQ before this attempt. The `main` to `prepared` ancestry check passed.
No commits, pushes, new merges, version changes or sibling edits were made.
AQ owns publication and synchronization with any later main.

Visual reference: shared Settings product design and visual-acceptance checklist;
there is no separate Settings PNG in the manifest. Delivered subset: sign-in
text within the existing record table, plus verified/refused/unknown fixture
rows and browser assertions at 1440px, 390px and 320px. No layout, style or
control changes. Current screenshots and visual review remain unverified:
Chromium is absent in this sandbox. Historical captures above do not verify
this tree.

Checks and limits for this follow-up are recorded in the handoff result.
The mounted server's focused API integration test could not compile offline
because `async-trait` is not cached; PostgreSQL is also absent. Its existing
`imported_and_file_logins_report_verified_refused_or_unknown_sign_in` test
covers live probes, imports, rejection, expiry and secret exclusion, but was
only inspected here. It must be run in the server's supported CI environment;
Dashboard mocked endpoint tests are not live provider qualification.

Final local evidence:

- `pnpm test src/api/providerRecords.test.ts src/features/settings/ProviderRecords.test.tsx src/features/settings/Providers.test.tsx --maxWorkers=1`: 28 tests passed in three files, including fake-clock expiry without a new poll. The first cold run hit the shared route setup deadline; the warmed retry passed, followed by the final 28-test run.
- `pnpm typecheck`: passed on the final tree.
- `VITE_PROVIDER_RECORDS=true pnpm exec vite build --outDir /tmp/aq-provider-sign-in-production --emptyOutDir`: passed, with the existing chunk-size warning.
- `node scripts/check-bundle.mjs /tmp/aq-provider-sign-in-production`: passed; no mock code or fixtures.
- `VITE_PROVIDER_RECORDS=true PLAYWRIGHT_BROWSERS_PATH=/opt/aq-browser/browsers pnpm test:e2e tests/provider-records.spec.ts --output=/tmp/aq-provider-sign-in-playwright --workers=1`: four launch failures; Chromium absent, no browser assertions or captures ran.
- In the server mount, with `CARGO_TARGET_DIR=/tmp/aq-target`, `CARGO_BUILD_JOBS=1`, and `CARGO_HOME=/tmp/aq-cargo-home`, `cargo test --offline --locked -p aq-server --features provider_records --test it_access imported_and_file_logins_report_verified_refused_or_unknown_sign_in`: exit 101, missing cached `async-trait`; no API assertions ran.
- `git -c safe.directory=/aq/git-source --git-dir=/aq/git-source merge-base --is-ancestor main prepared`: exit 0. Prepared revision is `4f23463b46d556dfe2d8adf6b3f5c1ed127c71de`.
- Source/test/contract conflict marker scan and whitespace checks for all seven changed files: clean. No unresolved paths. Later main synchronization and publication belong to AQ.

### December 28 host verification

The four provider browser tests passed in Chrome at desktop and phone widths
(1440, 390 and 320 pixels) with the provider records build option enabled.
The tests now locate each account by its accessible action name and verify
the status in that row. The sign-in projection was separately exercised by
[server CI](https://github.com/aq-platform/aq-server/actions/runs/52024336649/job/160855851942)
in `imported_and_file_logins_report_verified_refused_or_unknown_sign_in`.
These checks use fixture credentials and controlled provider responses.
