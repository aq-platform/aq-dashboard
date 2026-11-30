# Settings route captures

Responses from a running AQ server for the Settings routes (and `/api/manual-agents`) that have no published
`protocol/` contract in aq-server. Each file is one `GET` answer. A file's name is its route under `/api` with `/`
written as `.`: `settings.profiles.limits.json` is `GET /api/settings/profiles/limits`. `source.json` records the
server and the date of the capture.

`src/api/settingsLiveContract.test.ts` runs every adapter over its capture. It also checks that the limits a save
replaces as a whole (profile store limits, delivery limits) are read back in full, groups the page does not show
included, so a save cannot reset them.

## Refresh

```sh
AQ_DAEMON_URL=http://127.0.0.1:28080 AQ_SERVER_COMMIT=<deployed aq-server commit> node scripts/capture-settings-contracts.mjs
pnpm test settingsLiveContract
```

The script sends only `GET` requests. A test that fails after a refresh is drift between the dashboard and that
server. Fix the adapter before a release ships it. To cover another route, add an empty `{}` file with the route's
name, add its adapter to the test, and refresh.

These are real values from the owner's installation (role texts, levels, limits, node ids). Leave out routes that
carry personal data, such as provider accounts.
