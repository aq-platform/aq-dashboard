---
title: Use the selected project to filter workflow graphs
author: Jack
date: 2026-12-17
branch: recovery/playbook-catalog
cost: { minutes: 30, tokens: 68160 }
id: l-84a00d44
scope: repo
status: active
src: agent
touches:
  - src/api/adapters/playbookCatalog.test.ts
  - src/api/adapters/playbookCatalog.ts
  - src/features/playbooks/WorkflowGraph.tsx
  - src/features/playbooks/CurrentCatalog.test.tsx
---

## Decided
Treat the namespace as response identity. Only an explicit project selection filters the graph request. A project scope in a catalog record is a routing key and may refer to a different project.

## Tried and ruled out
The live catalog succeeded but a valid project scope tripped the name parser. Fixing just that parser exposed a second failure. Filtering by the catalog namespace gave a scope refusal for the first graph. Requesting the very same artifact without that filter returned its compiled entry and step. The artifact was present.

## Watch out
Check a real compiled step after opening the library from All projects. A visible heading alone passes even for a refused read. Preserve the namespace checks on responses.

In the code: src/features/playbooks/WorkflowGraph.tsx, src/api/adapters/playbookCatalog.ts and src/features/playbooks/CurrentCatalog.test.tsx. An implicit project_id can return 404 playbook_scope_refused.
