# Host API v1 (D1)

D2 owns shell mounting, routes, buttons, dialogs and notice presentation. This
module does not change any existing page.

Create one `PluginRuntime` for the signed-in shell lifetime. Inject a live
`project()` getter, dashboard navigation and deployment `base` (empty or `/aq`).
`navigate` receives a path including that base; adapt it if the router already
owns a basename. The HTTP default is browser fetch with the person's same-origin
session and the mutation header. Project navigation uses the existing
`scope=project:…` query convention.

Mount `<PluginLoader runtime={runtime} />` after the shell commits. Discovery waits
two animation frames, offering the shell its first paint. `start()` is idempotent
on this runtime, including StrictMode and repeated mounting. Use `usePlugins` to
subscribe to the immutable snapshot. Both slots are collected per plugin; a
register failure discards all of that plugin's registrations. Registration may
return a promise, but slot additions must finish before it settles.

Render each selected slot with `<PluginRender runtime={runtime} name={name}
render={spec.render} context={context} />`. This puts the callback invocation and
its React descendants below a plugin boundary. A failure removes that plugin's
slots, logs once and exposes one notice in the snapshot. D2 renders that notice
and calls `dismissNotice(name)` when dismissed. Unsupported versions never import.
A discovery 404 produces an empty snapshot for older servers.

`commands.call` returns unknown without an automatic retry. A plugin may call
again with its original explicit idempotency key; the host permits at most one
such retry per project/command/key. Further retries return a local 400. Generated
keys are fresh UUIDs for each call. Network errors have status 0. As with the human
HTTP client, a transport failure does not prove a mutation had no effect.

Generate author declarations with `node scripts/plugin-host-types.mjs`. Verify
reproducibility and the independent sample using `node scripts/check-plugin-host.mjs`.
Focused tests: `pnpm test src/plugins`.
