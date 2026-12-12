# Scoped playbook Settings (D4)

Build with `VITE_SCOPED_PLAYBOOKS=true` to enable the compile-time
`scoped_playbooks` flag. It is off by default. In mock mode, Settings gains a
Playbooks section. Select a project using the shell scope selector; All projects
shows the server defaults and run limits. The existing routing editor is removed
from Settings only while the flag is on.

Assignments and delivery facts participate in the Settings header Save and its
leave/reload warning. Drafts stay mounted across section and project switches.
The Playbooks link carries the selected project to the existing Library tab.
Event compatibility is informational and does not prevent saving.

This increment uses mocks, not a qualified server Settings contract:
`GET /api/settings/scoped-playbooks` returns `{revision, values}`; `PUT` accepts
`{expected_revision, values}` and merges changed setting keys. Keys follow the
D4 table. Project assignment `""` inherits the global assignment. Required checks
use `null` for not set, `[]` for explicitly no checks, and a string array for named
checks. Renumber migrations defaults to false; global run limits default to 3.
The catalog uses `GET /api/playbooks?project_id=…` and detail reads for `reacts_to`.
The fixture event names are `task.ready` and `results.ready`; server integration
must confirm the event wire names along with the Settings transport.

Visual reference: Settings uses the shared product design (no selected Settings
PNG), existing shell/panels/tokens, and responsive form columns. Delivered subset:
project assignment/delivery controls and global defaults. Desktop/phone visual
acceptance remains unverified here; no browser review was performed. No
Playbooks editor or server implementation is included in D4.

Verification against the integrated tree (2026-12-12):

- The retained D4 delivery consists of this document, the Settings API adapter,
  component/styles/tests, Settings integration, and mock adapter/registration:
  eight files relative to supplied main `f5019174`. The existing scoped library,
  description editing, and compile/version handlers remain registered.
- `pnpm typecheck`: passed (app, node, and test configurations).
- `VITE_SCOPED_PLAYBOOKS=true pnpm test src/features/settings/ScopedPlaybookSettings.test.tsx`:
  6 passed, 1 flag-off test skipped. Covers scoped choices, assignment keys,
  informational event warnings, required-check round trips, scoped navigation,
  global defaults/limits, draft retention, and save refusal.
- `pnpm test src/features/settings/ScopedPlaybookSettings.test.tsx src/features/settings/RoutingPolicyEditor.test.tsx`:
  25 passed, 6 flag-on tests skipped.
- `pnpm test src/features/playbooks/ScopedLibrary.test.tsx src/features/playbooks/ScopedEditing.test.tsx --maxWorkers=1`:
  23 passed with the default build flag.
- `pnpm exec vite build --outDir /tmp/aq-playbooks-build-off` and
  `VITE_SCOPED_PLAYBOOKS=true pnpm exec vite build --outDir /tmp/aq-playbooks-build-on`:
  both passed. `node scripts/check-bundle.mjs /tmp/aq-playbooks-build-off` and
  `node scripts/check-bundle.mjs /tmp/aq-playbooks-build-on`: both passed.

Build artifacts and dependency caches are under `/tmp`. The Git-dependent
bundle provenance manifest was not generated because this sandbox has no Git
metadata. Browser/live-server qualification remains outside this mock increment.
