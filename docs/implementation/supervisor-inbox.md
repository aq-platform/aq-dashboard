# Supervisor Inbox expandable messages

Inbox summaries expand independently using pointer, Enter or Space. Opening a
message and reading continuation pages never marks it read or acknowledges it.
The view renders server observations for sender identity, creation time, read
state, attachment names, thread, delivery and acknowledgment. Additional sender
identities, attachment metadata, stream, message ID, byte count and acknowledgment
time are available under Message metadata. Missing facts remain unavailable;
delivery never supplies a missing read or acknowledgment state.

The published supervisor-inbox-1 contract from aq-server task 6160e2a6 (PR #708)
is pinned under `contracts/live/supervisor-inbox`, with original DTO, schema,
fixtures and SHA-256 provenance from the authorized server checkout at
4261b8d1c339f28c70c6ddc6fa075b0059a61f32. Previous rollout field fallbacks remain
for older deployments. No server source was edited.

Truncated bodies offer Load more. Each authenticated same-origin GET is scoped
to the selected supervisor and message. It starts at body_next_offset, then uses
the returned next_offset until null. The server owns the bounded default page
size: the dashboard omits max_bytes instead of hardcoding a limit. No Settings
field for Inbox chunk size exists in the published contract. Pages must match
the requested identities, total byte count and UTF-8 progression. Errors retain
the displayed body and failed offset for Retry. Changing supervisors or body
snapshots aborts the previous request and discards its continuation.

Bodies remain untrusted text rendered by SupervisorMarkdown. No response URL is
fetched; HTML and images cannot execute. All metadata renders as React text.
The server's two published fixtures cover complete and truncated messages and a
final body page. Component tests derive a longer body with multiple pages, a
failed page and missing facts from those examples. These are labelled fixture
variants, not live server captures. Browser coverage expands the published
truncated example at 1440, 390 and 320px, checks its complete body and preserves
the existing keyboard, axe and overflow checks.

References reviewed: 09-supervisor-full-desktop.png and 12-supervisor-mobile.png;
Inbox has no separate approved mockup. Delivered subset is the existing Inbox
detail view with continuation controls and published facts, using existing tokens
and layout. Actual desktop/phone screenshots and visual acceptance remain
unverified: this sandbox has no installed Chromium. Browser tests fail at launch,
not in application assertions. Remote PR CI and live server behavior were not
verified here. Check commands and outcomes are recorded in the task result.

Verification in this attempt:

- `pnpm test -- src/features/supervisor/SupervisorInboxRow.test.tsx src/features/supervisor/SupervisorInboxContinuation.test.tsx src/api/supervisorInbox.test.ts`: exit 0, 25 tests passed.
- `pnpm typecheck` and `pnpm exec tsc -p tsconfig.test.json --noEmit`: exit 0.
- `pnpm lint`: exit 0.
- `pnpm exec vite build --outDir /tmp/aq-inbox-dist --emptyOutDir`: exit 0; existing chunk-size warning.
- `node scripts/check-bundle.mjs /tmp/aq-inbox-dist`: exit 0, no mock code or fixtures.
- `pnpm test > /tmp/aq-unit-tests.log 2>&1`: ended with exit 143, no test summary; full-suite success is unverified. The agent did not cancel the test.
- `pnpm exec playwright test --output=/tmp/aq-playwright-results --max-failures=1`: exit 1, Chromium executable absent; no browser assertions reached.
- `pnpm exec playwright test tests/supervisor-views.spec.ts --output=/tmp/aq-inbox-playwright --workers=1`: exit 1, all three cases failed at browser launch (Chromium absent).
- `pnpm exec playwright test tests/supervisor-views.spec.ts --list`: exit 0, three viewport cases discovered.

Source review used `diff -u` against snapshots of the supplied files retained
under /tmp, and readback of the new client, tests and contract pin. `/aq/main`
is absent, and this checkout has no Git metadata, so no main-history comparison
was possible. All build output, dependencies and test artifacts were kept under
/tmp. No commit, push, deployment or result-submission action was performed.

Final integration regression:
`pnpm test -- src/features/supervisor/SupervisorInboxRow.test.tsx src/features/supervisor/SupervisorInboxContinuation.test.tsx src/features/supervisor/SupervisorViews.test.tsx src/features/supervisor/SupervisorMarkdown.test.tsx src/api/supervisorInbox.test.ts src/api/supervisorPanes.test.ts`:
exit 0, six files and 44 tests passed.
