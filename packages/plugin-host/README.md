# @aq/plugin-host

Generated types only: no JavaScript, bundled React or application runtime.
The public entry is generated from `src/plugins/hostApi.ts`; local declaration
dependencies are included so authors do not need private dashboard aliases.

Regenerate with the repository's pinned pnpm dependencies installed:

```
node scripts/plugin-host-types.mjs
node scripts/check-plugin-host.mjs
```

Authors import `HostV1` with `import type` and use `host.react` and `host.ui` at
runtime. Use `@types/react` 19 and `lucide-react` as development dependencies:
Icon's actual props include `LucideIcon` and `LucideProps`. See
`samples/plugin-host` for a separately compiled author package. No publication
or registry access is required to use the local package.
