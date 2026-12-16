# Work readiness controls

Reference: `docs/design/02-work-explorer-v3.png`, product design §4, and this task's approved replacement filter row (the reference predates the readiness chips).

Delivered subset: the shared List/Gantt filter row, Open/work-state/history grouping, server-scoped open-state counts, short list reasons, Ready bar styling, and readiness ordering. Existing status icons, controls and design tokens are reused. The inspector continues reading the server's work readiness.

Source: `contracts/live/human-graph` matches all 11 published files from the authorized AQ Server revision `ec2f4a7e854379950d935d76fd1daf8e896ed8a2`; the source record includes their hashes. The project endpoint accepts readiness states only; Done/Canceled retain lifecycle filtering of its history pages. Project history pages without readiness show “Readiness unknown” for active rows.

Verification (Codex, 2026-12-16):

- `pnpm test -- src/features/work/Work.test.tsx src/features/work/readinessControls.test.tsx src/features/work/taskWork.test.ts src/features/work/gantt/ganttLayout.test.ts src/api/adapters/humanGraph.test.ts`: 81 tests passed. Covers both scopes, all filters in both views, shared URLs, counts, reasons, ordering and status agreement.
- `pnpm typecheck`: passed.
- `pnpm exec vite build --outDir /tmp/aq-dashboard-dist`: passed with the existing large-chunk warning.
- `node scripts/check-bundle.mjs /tmp/aq-dashboard-dist`: passed; no mock code or fixtures.
- `sha256sum -c /tmp/readiness-pin.sha256` in `contracts/live/human-graph`: all 11 source hashes passed; files were also compared byte-for-byte with the approved source.
- `python3 scripts/check-G3-contracts.py`: unavailable because this sandbox lacks Python's `jsonschema` module (and pip); the independent source/hash checks above passed.

Desktop and phone captures: unavailable; no browser is installed in this sandbox. The production bundle was built under `/tmp`, but browser rendering and live-server behavior were not reviewed. Source and jsdom review do not establish full-page visual acceptance; that review remains open.
