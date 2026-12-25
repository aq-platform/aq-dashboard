# Scoped playbook Library

The Library opens the scoped tree in ordinary and scoped builds, against an AQ server providing `/api/playbooks/library/`. `VITE_SCOPED_PLAYBOOKS=true` still selects the scoped settings and artifact-inspection contracts. Run history remains the second view. See [the restoration investigation](playbook-library-restoration.md) for the build-gate history and regression evidence.

The Library reads `/api/playbooks/library/`, `/{id}` and `/{id}/graph`. A project list request carries `project_id`. The tree groups project and server nodes separately. The `playbook` query parameter selects a playbook by ID, including children. The selected node reads its active workflow. The Versions tab can read a retained graph with `?compile=<id>`.

The tree supports arrow keys, Home, End, Enter and Space. The selected playbook shows its calls, events, inputs, outcomes and callers. Workflow uses the shared React Flow node cards, pan/zoom controls and step inspector for every compiled step. Follow a call to a child or return to the caller through the trail or browser history. Source links open the Description tab and focus the matching passage when the text is unchanged. A child shares the parent's read-only description.

Compile and Versions show the actor who started each compile and the editor when recorded. Delete refusals link to [Playbooks in Settings](scoped-playbook-settings.md) for each affected assignment.

Select a project to start an active workflow from a manual entry. The dashboard requires `dashboard.actions` and `playbooks.runs.start`. The action carries the library ID as its binding, the source revision as its expected version and the current artifact digest. The shared dialog accepts named text, number and boolean inputs and tracks the operation receipt.

## Visual and interaction checks

Use the [approved Playbooks reference](../design/06-playbooks.png) and the [visual acceptance checklist](../design/visual-acceptance.md). The scoped suite covers the Library, inspector, editing, history, call navigation and Settings at desktop and phone widths. The fixture build uses labelled sample data. Live deployment qualification is separate.

```sh
VITE_SCOPED_PLAYBOOKS=true pnpm exec playwright test tests/scoped-playbooks.spec.ts --workers=1
```
