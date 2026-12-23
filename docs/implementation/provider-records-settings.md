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

## Visual and check evidence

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

## AQ integration still required

AQ's checkout note explicitly says main was not integrated. Task head is
`d4f0c6e406004d59547e52a4e4902179e5d2f72d`; supplied frozen main is
`e53335640fb8a435fe052ef4f860a093dacd9bcb`. No commits, pushes or Git merge were
performed, in accordance with the assignment. Supervision was notified that AQ
must integrate latest main and rerun affected checks before publication.

The supplied main also changes `src/features/settings/index.tsx` to consolidate
legacy accounts into Providers. During integration preserve that default branch
behavior (`provider_records ? <ProviderRecords /> : <Providers />`) and the opt-in
record table. Preserve main's independent mock handlers alongside the new scoped
fixture handler in `src/mocks/handlers.ts`. These are anticipated integration
paths, not conflicts claimed resolved here. No current change contains conflict
markers. No version or migration numbers were changed. Hosted CI and delivery
remain pending.
