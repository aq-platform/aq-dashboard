# Results inline discussion

Reference: `docs/design/10-results-desktop-v2.png`, `13-results-mobile-v2.png`, and product design section 7. The December 10 owner request supersedes the reference's side discussion pane and phone comments sheet.

Delivered subset: a centered feed capped at 860 CSS pixels, with discussion beneath each post's actions at every screen width. A border and spacing separate comments from the report while keeping them in one card. Existing thread groups, annotations, posting, pagination, feedback actions and exact revision bindings remain in place. Discussions can collapse independently and preserve unfinished comment drafts. Closing restores focus to that post's Comments control.

Titles use the report's process outcome: success → Task Completed, failed → Task Failed, cancelled → Task Cancelled, expired → Task Expired. Missing, unknown and future outcomes use Task Result. Acceptance and evidence remain separate observations. The current contract has no decision-needed result type; the UI does not infer one from prose or acceptance.

Worker summaries now use normal body weight and increased line spacing below the short bold title. Literal paragraph and bullet line breaks, safe links and path wrapping are preserved. Long summaries retain the three-line clamp and explicit expand/collapse control.

Design review limits: no Astra agent or Codex design skill is exposed in this sandbox. Reference images were inspected by the implementing Codex agent; that does not fulfill the requested Astra/design-skill pass. No browser is installed at `/opt/aq-browser` or the standard Chromium/Chrome paths, so rendered desktop/phone captures and visual reflow verification could not be performed. No screenshots were fabricated or reused as current evidence. Full visual acceptance remains open.

Publication limits: this workspace has no Git metadata and the assignment forbids commit/push. PR publication, attaching screenshots, green CI and merging to main remain for the authorized runner/integration workflow. This file provides design notes for that PR; it does not claim one was created or merged.

Verification:

- `pnpm typecheck` passed, including a second run after the source changes.
- `pnpm exec vite build --outDir /tmp/aq-results-dist` passed (with the existing nonfatal large-chunk warning). Build output and dependency caches stayed under `/tmp`.
- `node scripts/check-bundle.mjs /tmp/aq-results-dist` passed: no mock code or fixtures.
- `node scripts/bundle-manifest.mjs /tmp/aq-results-dist` failed because `git rev-parse HEAD` cannot run without the supplied checkout's Git metadata. No provenance was fabricated.
- `pnpm test src/features/results/Results.test.tsx src/features/results/ResultText.test.tsx` initially could not resolve the temporary dependency links; after correcting those links, the text suite passed 24 tests but the results suite's cold route-loading hook exceeded its default 10-second allowance (37 skipped). No source timeout was changed.
- `pnpm test src/features/results/Results.test.tsx src/features/results/ResultText.test.tsx src/features/results/ResultMedia.test.tsx src/features/results/ResultMediaUpload.test.tsx src/api/adapters/resultsFeedback.test.ts --maxWorkers=1 --hookTimeout=60000` ran all five suites: 111 passed and two results-page tests failed. The other four suites passed all 76 tests. The failures were an assertion assuming revision text appeared only once inside a card and an invalid multi-post fixture. Both were corrected; the fixture now has a distinct report identity and sorts newest first as the feed contract requires.
- A subsequent `pnpm test src/features/results/Results.test.tsx --maxWorkers=1 --hookTimeout=60000` passed 36 tests and caught the fixture's remaining ordering issue before that final fixture correction.

All changed source and test diffs were reviewed against the supplied read-only `/aq/main` tree. Only the results feature files and this note differ. No commits, pushes or result-client submissions were attempted.

Final corrected results-page verification: `pnpm test src/features/results/Results.test.tsx --maxWorkers=1 --hookTimeout=60000` passed all 37 tests (exit 0). Combined with the four passing regression suites above, all 113 focused tests passed across the final applicable runs. Coverage includes title mapping (including absent/future outcomes), inline posting, per-post discussion placement, draft retention and focus return, safe prose/link rendering, summary expansion, media and upload behavior. jsdom emitted its existing canvas and scrollTo implementation warnings; no browser layout claim is based on those tests.
