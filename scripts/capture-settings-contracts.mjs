#!/usr/bin/env node
// Refreshes contracts/live/settings from a running AQ server: one GET per fixture already there, nothing else.
// Usage: AQ_DAEMON_URL=http://127.0.0.1:28080 AQ_SERVER_COMMIT=<deployed aq-server commit> node scripts/capture-settings-contracts.mjs
// A fixture's name is its route under /api with "/" written as "." (settings.profiles.limits.json is
// GET /api/settings/profiles/limits). Add a route by adding an empty `{}` file of its name and an adapter to
// src/api/settingsLiveContract.test.ts. Then run `pnpm test settingsLiveContract`: a failure is drift to fix.
import { readdir, writeFile } from "node:fs/promises";

const origin = process.env.AQ_DAEMON_URL;
if (!origin) throw new Error("Set AQ_DAEMON_URL to the AQ server's origin, for example http://127.0.0.1:28080");
const dir = new URL("../contracts/live/settings/", import.meta.url);
const headers = { "X-AQ-Request": "1", Accept: "application/json" };

async function get(path) {
  const response = await fetch(new URL(path, origin), { method: "GET", headers });
  if (!response.ok) throw new Error(`GET ${path} answered ${response.status}`);
  return response.json();
}

const product = (await get("/api/v1/bootstrap")).data.product;
const names = (await readdir(dir)).filter(name => name.endsWith(".json") && name !== "source.json").sort();
for (const name of names) {
  const path = `/api/${name.slice(0, -".json".length).replaceAll(".", "/")}`;
  await writeFile(new URL(name, dir), `${JSON.stringify(await get(path), null, 2)}\n`);
  console.log(`captured ${path}`);
}
const source = { server_version: product.version, server_commit: process.env.AQ_SERVER_COMMIT ?? null, captured_at: new Date().toISOString().slice(0, 10), routes: names.map(name => name.slice(0, -".json".length)) };
await writeFile(new URL("source.json", dir), `${JSON.stringify(source, null, 2)}\n`);
