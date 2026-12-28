# Live CLI fetch on the Providers page

On December 28, 2026, Chromium displayed **opencode · Pending · awaiting report · 1.19.6** for machine `fetch-proof`. The screenshot was taken at 09:42:32 UTC (01:42:32 Pacific). The row shows the preceding worker report at 01:42:31 Pacific.

![Providers during the OpenCode download](provider-cli-fetch.png)

## Verification

The [operation receipt and selected swarm fields](provider-cli-fetch.json) link operation `9e876b43-3a9e-4277-9a00-73a1a8c77525` to node `e844c1a0-d0ac-4918-8672-c8efd3b61274`. The owner endpoint accepted the request at 09:42:14.067 UTC. The timestamps below are UTC.

| Time | Observation |
|---|---|
| 09:42:32.222 | The worker's staging archive held 53,196,793 bytes. |
| 09:42:32.389 | The swarm API reported a fresh pending row with phase `awaiting_report`. |
| 09:42:32.400 | Playwright began capturing the page after checking the visible pending phase. |
| 09:42:32.558 | A second swarm read returned the same fresh phase and start time. |
| 09:42:33.228 | The staging archive held 56,539,129 bytes. |
| 09:42:49.024 | The worker logged successful installation. The subsequent report matched the requested archive digest. |

The byte counts are independent filesystem observations. The machine CLI API reports a phase and timestamps. A request by itself is insufficient because its initial status is stale.

## Environment and reproduction

I used an isolated, operator-run fixture for task 8a20122c after the AQ sandbox lacked PostgreSQL and Chromium. The fixture used disposable PostgreSQL 17, loopback listeners, a generated enrollment and credential-free provider records. The dashboard tree matches a430159f. The server was b8ee0a73 with a temporary test entry point serving the real admin and worker routers from the provider-records integration fixture. The worker was [97e9fa9b](https://github.com/aq-platform/aq-worker/pull/413). The test used only the service control and bundle paths. Its empty native template prevented task execution and caused native configuration warnings. No fleet credentials, provider logins or production services were involved.

1. Start the isolated server with provider records enabled. Enroll a disposable service node with a machine key. Start the dashboard with `VITE_PROVIDER_RECORDS=true` and its daemon URL pointing at the fixture.
2. Use an OpenAI record with the OpenCode CLI. Request a missing catalog bundle through the owner-only `POST /api/v1/machines/fetch-proof/cli-update` route with `x-aq-request: 1`, a new operation ID and CLI `opencode`. The fixture limited the encrypted download from the npm registry to about 3.5 MB/s so the transfer spanned multiple polls. The worker fetched and verified the published package.
3. Open Settings → Providers. Compare the row with `GET /api/v1/swarm` on both sides of the capture. Check the same machine, version, start time, fresh flag and final installed digest. A short transfer can finish between polls, as happened on the first Codex run.
