# Supervisor Inbox expandable messages

Delivered subset: concise Inbox summary buttons and independently expandable
message regions. Enter, Space and pointer activation toggle a row; focus stays
on its summary. Opening does not change server read or acknowledgment state.
Other supervisor tabs remain outside this change. Full bodies reuse
`SupervisorMarkdown`, including its raw HTML, unsafe URL and image protections;
summary and metadata strings render as React text.

The existing pane adapter preserves arbitrary server fields. As with the original
pane implementation, these are rollout assumptions, not a published server
contract. The row uses available `subject`/`title`/`summary`,
`body`/`content`/`text` (or supplied `full_body`), `created_at_ms`, boolean
`unread`/`read`, sender/author kind and project/component name, attachment names,
`thread_id`, `delivery_status`/`host_delivery`, and
`acknowledgment_status`/`agent_receipt`. Missing observations remain explicitly
unknown or unavailable; absent attachments are not presented as an empty list.
Server status values are displayed literally and independently.

No published Inbox detail or continuation endpoint exists in this checkout.
When `body_truncated` is true and no `full_body` is supplied, expansion shows the
available body and discloses that the remainder cannot be retrieved. It does not
follow arbitrary URLs from message data or guess an endpoint. Backend follow-up
**49b35e0b-93f5-4ad1-9b5d-abb7da797501**, “aq-server: publish supervisor Inbox
message details and truncated-body retrieval contract”, was created as a draft
subtask for routing to aq-server within this attempt's granted task scope.
It requests the missing summary/detail fixtures and an authorized continuation
API. Integrating that API remains dependent on its publication.

References reviewed: `09-supervisor-full-desktop.png` and
`12-supervisor-mobile.png`; Inbox has no separately approved mockup. The change
preserves the supervisor workspace and uses shared spacing, controls and panel
tokens. The browser fixture covers expanded Inbox rows at 1440, 390 and 320px,
with keyboard and axe checks and captures under `/tmp`. This sandbox has no
installed browser, so actual desktop/phone visual review, production-bundle
visual qualification and green CI cannot be claimed here.

## Verification

- `pnpm test -- src/features/supervisor/SupervisorInboxRow.test.tsx src/features/supervisor/SupervisorViews.test.tsx src/features/supervisor/SupervisorMarkdown.test.tsx src/api/supervisorPanes.test.ts`: exit 0, four files and 17 tests passed after the final source adjustment.
- `pnpm run typecheck`: exit 0.
- `pnpm exec vite build --outDir /tmp/aq-inbox-dist --emptyOutDir`: exit 0, with a chunk-size warning; repeated after the final source adjustment with output in `/tmp/aq-inbox-build.log`.
- `node scripts/check-bundle.mjs /tmp/aq-inbox-dist`: exit 0, no mock code or fixtures.
- `pnpm exec playwright test tests/supervisor-views.spec.ts --output=/tmp/aq-inbox-playwright --workers=1`: exit 1; all three cases failed at browser launch because the Chromium executable is absent. No screenshots or browser assertions were reached.

Source review used `diff -u` against `/aq/main` for existing files and read back
the added component, styles and tests. Changed files are limited to the Inbox
component/styles/tests, its tab integration, the supervisor browser fixture and
this evidence note. No full-suite, live API or remote CI run was performed.
