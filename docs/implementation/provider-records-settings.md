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

1. Records and machine CLI phases are polled. The typed account rejection maps
   to Needs import only for the matching provider/account. Neither a source file,
   provisionability nor an absent rejection proves successful sign-in; other
   subscription logins remain explicitly unverified. A record-bound successful
   login validation projection is still needed. No live server qualification was
   performed in this sandbox.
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

## Current-attempt checks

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

Original criteria 1, 2 and 5 remain uncovered as described above. Criterion 4 is
unverified on this tree. Requested the owner's versioned server technical handoff
via supervision, keeping the server mount read-only. Hosted CI and live server
qualification remain pending.
