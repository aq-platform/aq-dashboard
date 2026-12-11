# Results inline discussion

Reference: `docs/design/10-results-desktop-v2.png`, `13-results-mobile-v2.png`, and product design section 7. The December 10 owner request supersedes the reference's side discussion pane and phone comments sheet.

Delivered subset: a centered feed capped at 860 CSS pixels, with discussion beneath each post's actions at every screen width. A border and spacing separate comments from the report while keeping them in one card. Existing thread groups, annotations, posting, pagination, feedback actions and exact revision bindings remain in place. Discussions start collapsed to preserve feed density, open with each post’s Comments control, and can collapse independently while preserving unfinished comment drafts. Closing restores focus to that post's Comments control.

Titles use the report's process outcome: success → Task Completed, failed → Task Failed, cancelled → Task Cancelled, expired → Task Expired. Missing, unknown and future outcomes use Task Result. Acceptance and evidence remain separate observations. The current contract has no decision-needed result type; the UI does not infer one from prose or acceptance.

Worker summaries now use normal body weight and increased line spacing below the short bold title. Literal paragraph and bullet line breaks, safe links and path wrapping are preserved. Long summaries retain the three-line clamp and explicit expand/collapse control.

Design review limits: no Astra agent or Codex design skill is exposed in this sandbox. Reference images were inspected by the implementing Codex agent; that does not fulfill the requested Astra/design-skill pass. The initial attempt had no browser available. This rework downloads Chromium and Debian runtime libraries under `/tmp` and uses labelled mock data for browser verification and before/after captures. Full visual acceptance still requires the unavailable Astra/design-skill review and a live served-bundle review.

Publication limits: this workspace has no Git metadata and the assignment forbids commit/push. PR publication, attaching screenshots, green CI and merging to main remain for the authorized runner/integration workflow. This file provides design notes for that PR; it does not claim one was created or merged.

## Initial attempt verification (retained history)

- `pnpm typecheck` passed, including a second run after the source changes.
- `pnpm exec vite build --outDir /tmp/aq-results-dist` passed (with the existing nonfatal large-chunk warning). Build output and dependency caches stayed under `/tmp`.
- `node scripts/check-bundle.mjs /tmp/aq-results-dist` passed: no mock code or fixtures.
- `node scripts/bundle-manifest.mjs /tmp/aq-results-dist` failed because `git rev-parse HEAD` cannot run without the supplied checkout's Git metadata. No provenance was fabricated.
- `pnpm test src/features/results/Results.test.tsx src/features/results/ResultText.test.tsx` initially could not resolve the temporary dependency links; after correcting those links, the text suite passed 24 tests but the results suite's cold route-loading hook exceeded its default 10-second allowance (37 skipped). No source timeout was changed.
- `pnpm test src/features/results/Results.test.tsx src/features/results/ResultText.test.tsx src/features/results/ResultMedia.test.tsx src/features/results/ResultMediaUpload.test.tsx src/api/adapters/resultsFeedback.test.ts --maxWorkers=1 --hookTimeout=60000` ran all five suites: 111 passed and two results-page tests failed. The other four suites passed all 76 tests. The failures were an assertion assuming revision text appeared only once inside a card and an invalid multi-post fixture. Both were corrected; the fixture now has a distinct report identity and sorts newest first as the feed contract requires.
- A subsequent `pnpm test src/features/results/Results.test.tsx --maxWorkers=1 --hookTimeout=60000` passed 36 tests and caught the fixture's remaining ordering issue before that final fixture correction.

All changed source and test diffs were reviewed against the supplied read-only `/aq/main` tree. Only the results feature files and this note differ. No commits, pushes or result-client submissions were attempted.

Final corrected results-page verification: `pnpm test src/features/results/Results.test.tsx --maxWorkers=1 --hookTimeout=60000` passed all 37 tests (exit 0). Combined with the four passing regression suites above, all 113 focused tests passed across the final applicable runs. Coverage includes title mapping (including absent/future outcomes), inline posting, per-post discussion placement, draft retention and focus return, safe prose/link rendering, summary expansion, media and upload behavior. jsdom emitted its existing canvas and scrollTo implementation warnings; no browser layout claim is based on those tests.

## Rework of retained head 754d82eb

The retained head opened all discussions on initial render, inflating every feed card. Discussions now start collapsed and the Comments button toggles its own inline region. Closing still returns focus and preserves the draft; no sidebar or modal is restored because the owner explicitly requested inline discussion at every width. The result’s descriptive summary remains visible beneath its type title and can expand when long. Timeframe defaults and filtering are untouched.

Intentional browser contract changes (for the integration PR body/commit message):

- `results-discussion`: replaces desktop 420px sidebar and phone full-width dialog geometry with containment in the parent post, below its actions. Anchored threads, commenting, feedback actions, no horizontal overflow and axe checks remain.
- `decision-choices`, `results-feedback-draft`, `terminal-results-fixtures`, and `results-preview-links`: target the named inline `Result comments` region and open it using Comments on both desktop and phone. Posting, confirmed choices, draft footer visibility, task picking and popup destinations remain tested.
- `results-preview-links` and `terminal-results-fixtures`: summaries are body text rather than headings; tests now separately assert the type title and inspect summary content/links.
- `results-card`: all comment toggles start unpressed, reflecting independent collapsed discussions. The existing 520px desktop card cap remains. Title weight, normal summary weight, visible descriptive summary and exact result/revision identity remain covered.
- `visual/tablet`: the named inline region and explicit Close comments control replace the superseded modal/Escape interaction; focus return stays tested.
- `QuestionChoices`’ Results integration case and Results unit feedback flows explicitly open comments first. Per-post coverage checks collapsed initial state, independent regions, retained drafts, and focus return; eight type mapping cases remain.

Before captures use the supplied `/aq/main` snapshot (c5578a09), served from a temporary copy; after captures use this workspace. Both use deterministic, explicitly labelled fixture data and the existing unavailable-media placeholder. Screenshots live under `docs/implementation/evidence/results-inline-comments/`. They are current rendered evidence, not the approved mockups or live production evidence.

Git metadata is absent (`git status --short` fails with “not a git repository”), so fetching/rebasing main cannot be performed here. The runner supplied the integrated tree; publication, PR attachments and merging remain external.

## Rework verification environment

Dependencies: `pnpm install --store-dir /tmp/aq-pnpm-store --virtual-store-dir /tmp/aq-node-modules` passed. Browser: `PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-browsers pnpm exec playwright install chromium` passed. Debian runtime libraries and fonts were downloaded and extracted under `/tmp/aq-browser-libs`; fontconfig cache is under `/tmp/aq-font-cache`. No runtime libraries were installed into the source tree.

Browser commands use:

```sh
export FONTCONFIG_FILE=/tmp/aq-fonts.conf
export LD_LIBRARY_PATH=/tmp/aq-browser-libs/usr/lib/x86_64-linux-gnu:/tmp/aq-browser-libs/lib/x86_64-linux-gnu
export PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-browsers
```

`/tmp/aq-pw.config.ts` imports the unchanged repository Playwright config, sets absolute testDir and webServer cwd, and allows 15 seconds for assertions and 60 seconds per test. This is an environment-only allowance for sandbox loading, with no assertion, geometry or accessibility checks removed and no repository timeout changes. One browser worker avoids exhausting the sandbox’s 512-thread limit.

- `pnpm typecheck`: passed (exit 0).
- `pnpm exec vite build --outDir /tmp/aq-results-dist`: passed (exit 0; existing large-chunk warning).
- `node scripts/check-bundle.mjs /tmp/aq-results-dist`: passed, no mock code or fixtures.
- `pnpm test src/features/results/Results.test.tsx src/features/results/ResultText.test.tsx --maxWorkers=1 --hookTimeout=60000`: 60 passed, one per-post test failed because its second comment count had not loaded. The test now waits for the named Comments button.
- The initial 28-test browser command could not launch any test without missing system libraries. Two concurrent browser runs were subsequently interrupted (exit 130) after Chromium exhausted the thread quota; these runs are not used as UI evidence.
- `taskset -c 0,1 pnpm exec playwright test tests/results-card.spec.ts tests/results-discussion.spec.ts tests/results-feedback-draft.spec.ts tests/results-preview-links.spec.ts tests/results-qa-fixes.spec.ts tests/terminal-results-fixtures.spec.ts tests/decision-choices.spec.ts --workers=1 --output=/tmp/aq-pw-serial`: 18 passed, 10 failed. Failures included initial module loading, five-second feed loading deadlines, font fallback, and two unrelated terminal-fixture cases. Inline posting, both thread layouts, feedback controls, task picker, and preview links at 320px and 900px passed. The full run below uses longer loading waits; its initial browser still used the font fallback until a later fresh browser could use DejaVu Sans.

Visual inspection by the implementing Codex agent: reference images 10/13 were reviewed before editing, and actual 1440px and 390px before/after feed, comment and composer captures were inspected. The desktop collapsed fixture card measures 511.28px (the existing cap is 520px); phone comments stay inside the 358px post, with the composer and next post reachable by ordinary page scrolling. The feed, title/summary hierarchy, anchored thread identity and explicit close/post controls are the delivered subset. The owner’s inline request supersedes the reference sidebar/sheet composition. Media remains the honest unavailable fixture state; live media and exact platform-font fidelity are not qualified by these sandbox captures. The served captures use Vite mock mode, not a production AQ daemon. No Astra reviewer or design skill was available, so criterion 4 remains unmet.

- `pnpm test --maxWorkers=2 --hookTimeout=60000`: completed all 184 suites, 2,033 passed / 1 failed / 3 skipped (exit 1). The sole failure was `QuestionChoices`’ Results integration case assuming comments were open initially. It now opens the named Comments control and scopes its composer assertions to the inline region. No Decisions production code changed.

- `pnpm test src/features/results/Results.test.tsx src/features/results/ResultText.test.tsx src/features/results/ResultMedia.test.tsx src/features/results/ResultMediaUpload.test.tsx src/api/adapters/resultsFeedback.test.ts --maxWorkers=1 --hookTimeout=60000`: 113 passed, five suites (exit 0), including the corrected per-post test and restored collapsed-feed assertion.
- `pnpm test src/features/decisions/QuestionChoices.test.tsx --maxWorkers=1 --hookTimeout=60000`: eight passed (exit 0), correcting the only failure from the full unit run. The other 183 suites passed in that full run.
- `taskset -c 0-3 pnpm exec playwright test --config=/tmp/aq-pw.config.ts tests/results-card.spec.ts tests/results-discussion.spec.ts tests/results-feedback-draft.spec.ts tests/results-preview-links.spec.ts tests/results-qa-fixes.spec.ts tests/terminal-results-fixtures.spec.ts tests/decision-choices.spec.ts --grep-invert /agents --workers=1 --output=/tmp/aq-pw-results`: 24 passed, two failed (exit 1). One failure was the existing revision-text selector matching both the card and its now-retained hidden inline discussion header. The test now restricts that assertion to visible text and additionally verifies the full revision hash in its title. The other failure was phone label clipping with the sandbox's monospace fallback.
- `pnpm exec playwright test --config=/tmp/aq-pw.config.ts tests/results-qa-fixes.spec.ts --workers=1 --output=/tmp/aq-pw-qa`: four passed, one font-fallback label failure (exit 1); the revision identity assertion passes. No product typography or toolbar styles changed for this failure.
- After extracting DejaVu Sans under `/tmp`, `pnpm exec playwright test --config=/tmp/aq-pw.config.ts tests/results-qa-fixes.spec.ts --grep RA-21 --workers=1 --output=/tmp/aq-pw-fonts`: one passed (exit 0). All 26 focused browser cases therefore passed across the final applicable runs. Before/after captures were then refreshed and inspected with DejaVu Sans available.
- `pnpm exec playwright test --config=playwright.visual.config.ts tests/visual/tablet.spec.ts --grep 'results comments' --workers=1 --output=/tmp/aq-pw-tablet`: two passed (exit 0), covering inline discussion and focus return at 768px and 1024px.

Full browser command (with the browser environment above): `PW_PORT=4180 taskset -c 4-7 pnpm exec playwright test --config=/tmp/aq-pw.config.ts --workers=1 --output=/tmp/aq-pw-full`. The run includes all 550 default browser cases. Its first failure was unrelated to Results: `overview-attention.spec.ts` desktop row height measured 79px against a 64px cap. Overview source and tests are untouched. The process finished without a slow-check timeout.

The Overview row-height failure also passed without any source or test changes after DejaVu Sans became available: `PW_PORT=4180 pnpm exec playwright test --config=/tmp/aq-pw.config.ts tests/overview-attention.spec.ts --grep desktop-1440 --workers=1 --output=/tmp/aq-pw-overview-fonts` passed one test (exit 0). The original full-run failure is still reported rather than relabelled as a green full run.

The full run also exposed a genuine 320px expanded-summary reflow bug after the normal font became available: the feed item's automatic grid minimum made the post 316px wide inside a 288px track and the document 332px wide. The fix adds `min-inline-size: 0` to feed list items, allowing existing summary wrapping to work without clipping or hiding content. The same rendered fixture now measures document width 320px at viewport width 320px, with no overflowing elements. The original `results-preview-links` 320px no-overflow assertion is retained. Production build and bundle-content check were rerun successfully after this CSS change.

Final reflow verification: `PW_PORT=4180 pnpm exec playwright test --config=/tmp/aq-pw.config.ts tests/results-card.spec.ts tests/results-discussion.spec.ts tests/results-preview-links.spec.ts tests/results-qa-fixes.spec.ts --workers=1 --output=/tmp/aq-pw-reflow` passed all 14 tests (exit 0) after the grid-item fix, including desktop card density/typography, inline threads, the visible exact revision, all preview widths (1440/900/390/320), and phone filter labels. Fresh 320px expanded-summary and inline-comment captures are retained as `after-320-preview-feed.png` and `after-320-preview-discussion.png` and were visually inspected. The CSS fix constrains the grid item; it does not use overflow hiding to conceal content.


Final full-browser result: **543 passed / 2 failed / 5 skipped** (550 collected; exit 1). Both failure cases subsequently passed: the unchanged Overview assertion after the font setup, and the 320px preview case after the grid-item fix as part of the 14/14 reflow run. This is coverage across corrected runs, not a claim that the original full command exited green. No full-suite repeat was made after the targeted corrections.

Final source diffs were reviewed against `/aq/main`. The full browser suite writes some hard-coded non-task screenshot paths; those generated images were restored to the supplied main snapshot (or removed when newly generated), and generated `node_modules` caches and `test-results` were removed. Only the Results source/tests, the Results integration case in `QuestionChoices`, these notes, and the task’s 12 screenshots are retained. No commits, pushes, PR writes, AQ result-client submissions, or task-state changes were performed.
