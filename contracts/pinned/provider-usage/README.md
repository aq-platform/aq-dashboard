# Provider usage pin and verification

This scoped pin is for the Antigravity enrichment of `ProviderUsage` only.
The other Dashboard read contracts retain their existing pins.

Source: [dashboard-read schema](https://github.com/aq-platform/aq-server/blob/4f84a79b3e9269f6514775702aa23fc0ecff4d97/protocol/dashboard-read/v1/schema.json),
Server revision `4f84a79b3e9269f6514775702aa23fc0ecff4d97`.
SHA-256: `d1300aa76996b32fddfe507382adb4c26c22953d4546665b0c2b39bb89efcb61`.
The schema was fetched read-only from the revision's raw GitHub URL and its bytes
were checked with `sha256sum contracts/pinned/provider-usage/schema.json`.
The result matches the assignment's digest; an adapter test also asserts it.

Behavior was read against the same revision's
[provider-usage service](https://github.com/aq-platform/aq-server/blob/4f84a79b3e9269f6514775702aa23fc0ecff4d97/crates/aq-server/src/dashboard_api/service.rs)
and [Antigravity projection](https://github.com/aq-platform/aq-server/blob/4f84a79b3e9269f6514775702aa23fc0ecff4d97/crates/aq-provider-quota/src/antigravity.rs).
The projection emits an empty legacy window list and independently optional,
nullable balance, reset and observation fields for each pool window. Missing or
expired balances are unavailable. The Dashboard renders remaining percentages
without converting them into used percentages; cached pool balances become
unavailable after `fresh_until` or a failed refresh. A retained observation keeps
its age and stale label. Legacy provider window freshness retains its existing
polling grace.

`multiple-pools.json` is synthetic, not a live observation. Its deliberately
arbitrary pool IDs and labels exercise the Server-supplied catalog without
hard-coding a catalog in the UI. It includes both windows for two pools, empty
legacy windows, zero and full remaining balances, a missing reset, and existing
Claude/Codex usage. Tests vary it for omitted/empty enrichment, absent/null
observations and balances, and expiry. The Shell integration test uses the
existing mock bootstrap's negotiated API version for its envelope; the retained
fixture and adapter tests use `dashboard-read-1`.

Focused checks (2026-12-14):

- `pnpm exec tsc -b --pretty false`: exit 0.
- `pnpm test -- src/api/adapters/providerUsage.test.ts src/components/ProviderUsageStrip/ProviderUsageStrip.test.tsx src/app/useProviderUsage.test.ts src/app/Shell.test.tsx`: final rerun exit 0, 4 files passed, 102 tests passed and 3 existing skips. Covers adapter decoding, pool rendering, legacy rows, accessible account-wide and pool list names, hidden disclosure content, Escape dismissal and focus restoration, and failed-refresh freshness.
- Earlier runs caught and corrected two integration-test assumptions: the mock
  bootstrap API version, and jsdom's lack of native Enter activation on summary.
  The final test uses the existing click-open path and keyboard Escape dismissal.
- One run reported all 102 assertions passing (3 existing skips), then exited 143;
  the final rerun exited 0 with 4 test files passed, 102 tests passed and 3 skipped. jsdom also reports its existing
  unimplemented canvas context warning.
- Full Python JSON Schema validation was not run: `jsonschema` is absent, and
  `python3 -m pip install --target /tmp/aq-jsonschema --cache-dir /tmp/aq-pip-cache jsonschema`
  failed because this Python has no pip. The schema and fixture parse as JSON;
  the adapter tests assert the exact schema digest and exercise the fixture.

Deployed observation blocker: no deployed Dashboard/Server origin or authenticated
Dashboard session was supplied in this sandbox (`AQ_DAEMON_URL` is unset). No
live `/api/v1/provider-usage` request was attempted and no live quota values are
claimed. Fetching pinned source is not a deployed service observation.

Visual subset: the existing account-wide header disclosure now contains pool
lists using shared spacing, text and freshness styles. References inspected:
`docs/design/08-agents-focus-desktop.png` and `11-agent-mobile-v2.png`, manifest,
product design section 3 and visual acceptance instructions. Desktop and phone
captures, browser keyboard activation, reflow and served-bundle visual review
remain unverified: `/opt/aq-browser` is absent. No full visual acceptance is
claimed. No production build or full-suite run was needed for this scoped change.
