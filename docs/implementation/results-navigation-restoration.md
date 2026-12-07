# Restore Results navigation

PR description: Results was omitted from both the desktop rail and phone bar
because `src/app/destinations.ts` included `results` in `NAV_HIDDEN`. Remove that
entry so the existing capability-gated Results page is reachable again. Preserve
the existing feed, explicit Load more paging, exact revision detail and comments
implementation. The pinned results-feedback contract maps the feed/detail reads
to `/api/v1/results` and `/api/v1/results/{id}/revisions/{revision}`; comments use
the latter path's `/comments` endpoint.

The hiding configuration describes these destinations as incomplete surfaces.
The precise removal commit/PR and its original rationale **could not be verified**:
`git log -12 --oneline` fails because the authorized checkout has no `.git`
directory, and `/aq/main` is also a history-free snapshot. No removal SHA is
inferred from the supplied main revision. This part of acceptance criterion 3
remains unverified and must be filled in from the integration repository's Git
history before claiming that criterion is met.

One regression gap is fixed: existing shell expectations filtered their expected
destinations through `NAV_HIDDEN`, so hiding Results did not fail those tests.
New independent assertions require Results in both navigation variants and
exercise feed → exact revision → comments → Back to results, including heading
focus and the selected navigation state. Scope preservation now explicitly
covers Results. Existing desktop/phone browser checks enter through Results
navigation and retain their discussion, accessibility and overflow assertions.

Verification:

- `pnpm test src/features/results/Results.test.tsx -t 'navigation opens'`:
  before restoration, both new cases failed because the Results link was absent.
- `pnpm test src/features/results/Results.test.tsx src/app/Shell.test.tsx`:
  64 passed, 3 unrelated Decisions cases skipped. Includes the existing paging
  check and both new navigation/detail/comments cases.
- `pnpm test src/app/Shell.test.tsx -t 'keeps project scope'`: after extending the
  scope case, 2 passed, 38 unselected tests skipped.
- `pnpm typecheck`: passed after correcting a Testing Library option in the new
  test; the first run correctly rejected the unsupported `exact` option.
- `FIXTURE_SHOTS=/tmp/aq-results-shots PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright pnpm exec playwright test tests/results-discussion.spec.ts --output=/tmp/aq-results-browser --workers=1`:
  both cases could not launch Chromium because `libglib-2.0.so.0` and other
  system libraries are missing. Browser assertions and screenshots were not
  reached. A temporary apt dependency lookup also failed on sandbox setgroups
  permissions; no system packages were installed.

Visual reference: `docs/design/10-results-desktop-v2.png` and
`docs/design/13-results-mobile-v2.png`, inspected for this change. Delivered subset:
restored navigation into the existing Results composition; no page styling or
content redesign. Desktop/phone screenshot review and live server qualification
remain unverified. No production bundle was built or deployed; no PR was opened,
and no commit or push was performed.
