# Supervisor history task references

The shared global/project conversation now renders owner and supervisor history bodies as literal text with server-resolved task links. Captions use the plain-text task title, falling back to the unchanged body span for empty or whitespace-only titles. Destinations use the existing `/work/{task_id}?scope=project%3A{project_id}` router convention, including targets outside the selected conversation's project. Unmatched text, HTML-looking strings, Markdown destinations and URLs remain literal text; the browser does not fetch message-supplied images. Supervisor history previously interpreted Markdown; this task's plain-text contract now applies to both authors.

The history adapter accepts the prior shape and optional empty reference arrays. It validates closed reference objects, UUIDs, safe integer half-open UTF-16 offsets, nonempty spans, body range, ordering, nonoverlap, surrogate boundaries, at most 64 spans, and titles up to 256 Unicode characters. Existing body/digest verification still runs against the original body. Malformed enrichment rejects the response under the existing contract-error policy; the application shows its compatibility gate rather than creating incorrect links.

## Contract provenance

- Server revision reported deployed by operator 562 in the assignment: `1f95246c949898119b34552a9922d98d31dc3362`, at 19:36 UTC; PR #763 merge `6986de70ea90a07ddd8f1e91f9ea767b6cae11e0`.
- Vendored schema: `contracts/live/supervisor-conversation/schema.json`; source metadata: sibling `source.json`.
- Retrieved the exact revision's public schema with `curl -fLsS https://raw.githubusercontent.com/aq-platform/aq-server/1f95246c949898119b34552a9922d98d31dc3362/protocol/human-supervisor-conversation/v1/schema.json -o /tmp/supervisor-schema.json` (exit 0).
- `sha256sum /tmp/supervisor-schema.json` returned `773c7819ad034b15b48f0682dfb03750f453a010dd115ab116b51782bd3372d4`, matching the assignment. The pin test independently checks the vendored bytes, commit and digest. The schema diff adds only TaskReference and the optional fields on both history item types.
- Read the README at the same revision. Existing older examples/captures retain their original provenance and are not presented as new deployed evidence.

## Focused verification

Command: `pnpm test -- src/api/adapters/supervisorTaskReferences.test.ts src/api/adapters/supervisor.test.ts src/api/adapters/supervisorLiveContract.test.ts src/features/supervisor/SupervisorConversation.test.tsx`.

Final outcome: exit 0, four test files and all 120 tests passed. The run emitted a jsdom canvas `getContext` availability warning; it had no failing tests.

Coverage includes supplementary characters before and between references, full IDs and prefixes, qualified references, original unmatched slices, missing and empty enrichment, unknown/ambiguous tokens, blank titles, hostile bodies/titles, actual router clicks carrying the cross-project scope, and invalid spans/UUIDs/limits. Both global and project conversations exercise both owner and supervisor history items. These are labelled deterministic MSW responses, not deployed history observations.

The initial run had 115 passing and five failing tests: three new assertions used whitespace-normalizing text queries against intentionally exact multiline text, and two expected a local history error instead of the application's existing contract compatibility gate. Corrected the assertions to inspect exact text and the actual compatibility gate; no production behavior was changed to accommodate them.

Type check: `pnpm exec tsc -b --pretty false` (exit 0).

## Deployed verification: pending

Exact access blocker as of 2026-12-13: `/opt/aq/bin/aq commands` advertises project-scoped knowledge/task reads, but no human owner-conversation discovery/history command. The only AQ connection supplied is the scoped `AQ_CHANNEL`; no authorized Dashboard/Server HTTP origin or owner HTTP session is supplied. This sandbox also has no `/opt/aq-browser` browser installation. No attempt was made to bypass the declared command grants or create owner test data.

Existing evidence searches, each exit 0 with an empty authorized knowledge result (`nodes: []`, `next_cursor: null`):

- `/opt/aq/bin/aq knowledge search '1f95246c' --kind knowledge --limit 5 --json`
- `/opt/aq/bin/aq knowledge search 'task references' --kind knowledge --limit 5 --json`
- `/opt/aq/bin/aq knowledge search 'e46cd336' --kind knowledge --limit 5 --json`

The revision above is the assignment's deployment report, not an independently observed live revision. No deployed history response or deployed navigation was observed. Public schema retrieval and local router tests establish contract compatibility and fixture navigation only. Live verification remains pending an authorized read-only owner history endpoint/session or suitable retained evidence. No conversation contents were collected.

## Visual scope and limits

Inspected `docs/design/manifest.json`, product design section 5, the visual acceptance instructions, and references `04-supervisor-chat.png`, `09-supervisor-full-desktop.png`, and `12-supervisor-mobile.png`. Delivered subset: inline task captions and focusable links inside the existing message bubbles, sharing existing body, accent and focus styles. Chat layout and controls use their existing components. Desktop/phone captures and served-bundle visual review were unavailable because the sandbox lacks a browser; full visual acceptance is not claimed. No deployment, commit, push, or owner mutation was performed.
