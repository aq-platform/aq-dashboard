---
title: Give each provider one dashboard name and preserve its credential references
author: Jack
date: 2026-12-15
branch: fix/provider-account-labels
cost: { minutes: 12, tokens: 92138 }
id: l-c7c0f05a
scope: repo
status: active
src: agent
touches:
  - docs/specs/0002-product-design.md
  - src/components/ProviderUsageStrip/ProviderUsageStrip.tsx
  - src/features/settings/CandidatesEditor.tsx
  - src/features/settings/Providers.test.tsx
  - src/features/settings/Providers.tsx
  - src/api/adapters/configuredProviders.ts
  - src/api/providerLabels.ts
  - src/components/ProviderLimits/ProviderLimits.tsx
  - src/components/ProviderUsageStrip/ProviderUsageStrip.test.tsx
  - src/features/agents/swarm/SwarmPane.tsx
---

## Decided
Use Claude, OpenCode, Codex and Antigravity consistently for the provider controls. The owner expects a single heading for the slider and usage together. A generated credential profile can have a readable display ID.
## Tried and ruled out
Renaming the stored records would change how the server recognizes credentials. The same four accounts appear in the membership, credential and quota APIs because each reports a different part of their state. Deleting one would lose information.
## Watch out
Preserve distinct accounts and custom profiles. Reload needs the exact versioned credential. A provider removed from membership can still own a saved login.
In the code: src/api/providerLabels.ts, src/features/settings/ProviderAccounts.tsx and the server's aq-provider-records and aq-selection crates.
