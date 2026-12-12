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
acceptance remains unverified here because this sandbox has no browser. No
Playbooks editor or server implementation is included in D4.
