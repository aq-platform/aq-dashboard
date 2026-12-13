# Scoped playbooks Library (D2)

The `scoped_playbooks` build flag is exposed as `VITE_SCOPED_PLAYBOOKS=true`, following the dashboard's Vite build-time environment convention. It defaults to off. It replaces only Library; the existing Run history remains the second view. Build with:

```
VITE_SCOPED_PLAYBOOKS=true pnpm exec vite build --outDir /tmp/aq-scoped-build --emptyOutDir
```

The Library reads `/api/playbooks/`, `/{id}` and `/{id}/graph` using the ticket's plain JSON contracts. A project list request carries `project_id`; the tree groups project and server nodes separately. The `playbook` query parameter selects a playbook by ID, including children. Reads carry no compile/version pin. Mock mode serves explicitly labelled deterministic contract fixtures, including two projects, parent/child nodes, all compilation statuses and a chain containing two individually selectable joins.

The tree supports Up/Down, Left/Right, Home/End and Enter/Space with roving focus. The selected playbook shows five linked contract lists and Workflow, Description, Compile and Versions tabs. Only Workflow is implemented here; D5/D6 own the other contents. Each graph step is a native selectable button; chain outlines preserve all steps. Phone layouts show the selected detail with an All playbooks exit and scroll the diagram inside its own labelled region.

Visual reference: `docs/design/06-playbooks.png` and the Library/workflow composition described in `docs/design/visual-acceptance.md`. Delivered subset: tree, header, tabs and Workflow. No screenshot comparison or visual acceptance is claimed: this sandbox has no Chromium executable. The added `tests/scoped-playbooks.spec.ts` exercises 1440px, 390px and 320px overflow/axe checks plus child selection, reload, Back and tree keyboard navigation when run in a browser-equipped environment:

```
VITE_SCOPED_PLAYBOOKS=true pnpm exec playwright test tests/scoped-playbooks.spec.ts --workers=1 --output=/tmp/scoped-playwright
```

Description editing, compilation actions and version management remain outside D2. Server integration has not been verified; the server contract is being implemented in parallel.
