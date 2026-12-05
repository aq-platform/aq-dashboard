# Results preview links — 2026-12-05

Delivered subset: explicit HTTP(S) links in Results summaries, revision comments,
and original comment history. Worker prose stays literal React text; the shared
Results renderer validates schemes and preserves URL spelling, prose punctuation,
newlines, path wrapping and summary expansion. There was no reusable safe-link
component; the existing Knowledge renderer additionally interprets Markdown.

## Visual review

References: `docs/design/10-results-desktop-v2.png` and
`docs/design/13-results-mobile-v2.png`, Results section of specification 0002,
and `docs/design/visual-acceptance.md`.

Reviewer: Codex, by inspecting actual compiled-fixture screenshots. Desktop
1440×900 retains the centered card feed and 420px discussion panel. Phone
390×900 retains the stacked card, full-width discussion, composer and close
control. Long URLs wrap, keyboard focus is visible, punctuation stays outside
links, and HTML/scheme examples display as inert text. Also inspected 320px
feed and 900px discussion captures; browser assertions cover all four widths
without page or discussion horizontal overflow. Existing card/discussion tests
also cover 390×844 and run axe accessibility checks.

- [Desktop expanded summary](results-preview-1440-feed.png)
- [Phone expanded summary](results-preview-390-feed.png)
- [Desktop revision discussion](results-preview-1440-discussion.png)
- [Phone revision discussion](results-preview-390-discussion.png)

Deferred differences: this is the preview-link increment, not full Results design
acceptance. The labelled fixtures have unavailable media rather than the mockup's
retained screenshots/video; existing shell, typography, filters and feedback UI
were preserved. No live AQ deployment or real hosted preview was qualified.
Preview destinations were intercepted deterministically after full URL navigation,
including localhost port, paths, query strings and fragments.

Served bundle: Vite's preview server on `http://127.0.0.1:4178` served
`/tmp/aq-dashboard-fixture`, built from these source changes. Its Results chunk
`assets/results-CSOgAsHT.js` SHA-256 is
`a70319acbd048335959da2df90b48004c160f76cb11c570fb0fa7b7f5f5e434a`.
The separately built production Results chunk `assets/results-Dj0AEPwh.js` is
`19891c621f152f061790c85ad5cdf922fafc14975aa0b433c16cd513aab58f66`.

## Checks and outcomes

All commands ran from `/aq/work`; build output, dependencies, browser downloads,
libraries and caches were directed to `/tmp` (workspace dependency links only).

```sh
pnpm test src/features/results/ResultText.test.tsx src/features/results/Results.test.tsx
# PASS: 2 files, 43 tests. Existing jsdom canvas/scrollTo warnings.
pnpm exec tsc -p tsconfig.app.json --incremental --tsBuildInfoFile /tmp/aq-app.tsbuildinfo
# PASS: exit 0.
pnpm exec tsc -p tsconfig.node.json --incremental --tsBuildInfoFile /tmp/aq-node.tsbuildinfo
# PASS: exit 0, including the final browser test source.
pnpm lint
# PASS: build/release script syntax lint.
VITE_FIXTURE_BUILD=true pnpm exec vite build --mode mock --outDir /tmp/aq-dashboard-fixture > /tmp/aq-fixture-build.log 2>&1
# PASS: compiled labelled-fixture build.
pnpm exec vite build --outDir /tmp/aq-dashboard-production > /tmp/aq-production-build.log 2>&1 && node scripts/check-bundle.mjs /tmp/aq-dashboard-production
# PASS: production compile and no mock code or fixtures. Existing chunk-size warning.
```

Browser commands used this temporary config at `/tmp/aq-preview.config.mjs`:

```js
import base from '/aq/work/playwright.config.ts';
export default {
  ...base,
  testDir: '/aq/work/tests',
  outputDir: '/tmp/aq-results-browser',
  workers: 2,
  webServer: {
    command: 'pnpm exec vite preview --host 127.0.0.1 --port 4178 --strictPort --outDir /tmp/aq-dashboard-fixture',
    cwd: '/aq/work',
    url: 'http://127.0.0.1:4178',
    reuseExistingServer: false,
  },
};
```

Exact browser commands (temporary shared libraries and Liberation Sans font
configuration were necessary in this minimal sandbox):

```sh
FONTCONFIG_FILE=/tmp/aq-fonts.conf LD_LIBRARY_PATH=/tmp/aq-browser-libs/usr/lib/x86_64-linux-gnu:/tmp/aq-browser-libs/lib/x86_64-linux-gnu PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright RS_H_SHOTS=/tmp/aq-results-shots FIXTURE_SHOTS=/tmp/aq-results-shots pnpm exec playwright test --config /tmp/aq-preview.config.mjs results-preview-links.spec.ts results-card.spec.ts results-discussion.spec.ts results-qa-fixes.spec.ts results-feedback-draft.spec.ts > /tmp/aq-browser-checks.log 2>&1
# 16 passed; RA-21 phone filter labels failed with monospace fallback fonts.
FONTCONFIG_FILE=/tmp/aq-fonts.conf LD_LIBRARY_PATH=/tmp/aq-browser-libs/usr/lib/x86_64-linux-gnu:/tmp/aq-browser-libs/lib/x86_64-linux-gnu PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright pnpm exec playwright test --config /tmp/aq-preview.config.mjs results-qa-fixes.spec.ts -g RA-21 > /tmp/aq-phone-font-check.log 2>&1
# PASS: 1 test after restricting the temporary font directory to Liberation Sans.
FONTCONFIG_FILE=/tmp/aq-fonts.conf LD_LIBRARY_PATH=/tmp/aq-browser-libs/usr/lib/x86_64-linux-gnu:/tmp/aq-browser-libs/lib/x86_64-linux-gnu PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright RS_H_SHOTS=/tmp/aq-results-shots FIXTURE_SHOTS=/tmp/aq-results-shots pnpm exec playwright test --config /tmp/aq-preview.config.mjs --output /tmp/aq-final-visual results-preview-links.spec.ts results-card.spec.ts results-discussion.spec.ts > /tmp/aq-final-visual.log 2>&1
# PASS: 8 tests, refreshed screenshots inspected with corrected fonts.
```

[Final browser output](browser-checks.txt) and
[phone filter rerun](phone-filter-check.txt) are retained here.
Earlier attempts failed on a Node JSON import
(test now reads the pinned JSON fixtures using readFileSync), missing Chromium
libraries, then missing fonts. An initial mock-mode build passed compilation but
`node scripts/check-bundle.mjs /tmp/aq-dashboard-dist` rejected `proposed-0`;
the production-mode build/check above passed. No application source changes
were made for these environment issues.

## Source and delivery

`git status --short` and `git rev-parse HEAD` both failed: the authorized workspace
has no Git metadata. Thus the actual source commit is unavailable; the assignment's
release hash is context, not a verified checkout identity. No commit, push, merge,
deployment or result-client submission was performed. Delivery is the runner's
retention of the workspace edits and this evidence. Source diff reviewed against
temporary copies of ResultCard and ResultDiscussion, plus new-file diffs for
ResultText and both test files.
