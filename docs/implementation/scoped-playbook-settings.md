# Scoped playbook Settings

Build with `VITE_SCOPED_PLAYBOOKS=true` to enable the Playbooks section alongside the scoped Library. Keep this flag off for servers without the `scoped_playbooks` feature. With the flag on, the Library takes over editing the routing policy.

Select a project to assign its routing and delivery playbooks, set required checks or enable migration renumbering. Select All projects to change server defaults and run limits. Drafts stay mounted across section and project switches. The Settings header controls Save and warns about unsaved changes when leaving. **Add or edit playbooks** opens the Library with the selected project.

## Owner API

The catalog comes from `GET /api/playbooks/library/?project_id=…`. Detail reads supply `reacts_to`. The form warns if a routing playbook lacks `aq.work.route_needed` or a delivery playbook lacks `aq.work.result_ready`. A warning permits saving.

The dashboard reads each setting with `GET /api/v1/settings/value?key=…`. It submits changed keys individually through `PUT /api/v1/settings/value` with `{key, value, expected_revision, operation_id}`. Each key has its own revision and each write has its own UUID. The form rechecks revisions and validates the receipt for each write. If a save stops partway through, the next save checks which changes already landed. A conflicting edit stays in the form.

| Key | Meaning |
| --- | --- |
| `global.playbooks.routing`, `global.playbooks.delivery` | Installed defaults are `routing` and `delivery`. |
| `global.playbooks.supervisor_fix_attempts`, `global.playbooks.max_run_depth` | Nonnegative whole numbers with a default of 3. |
| `project.<id>.playbooks.routing`, `project.<id>.playbooks.delivery` | An empty string inherits the global assignment. |
| `project.<id>.delivery.required_checks` | `null` leaves checks unset. An empty array explicitly requires none. A nonempty array lists named checks. |
| `project.<id>.delivery.renumber_migrations` | Defaults to false. |

## Verification

Run the Settings unit tests with the flag on and off. The scoped Playwright suite exercises project assignment, required checks and migration renumbering at 1440, 390 and 320 pixels against the compiled fixture build. See [Library](scoped-playbooks-library.md) for browser test instructions.
