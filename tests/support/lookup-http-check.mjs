// Focused server check when Chromium is unavailable; this is NOT browser evidence.
// Start lookup-server.mjs, then: node tests/support/lookup-http-check.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
const origin = `http://127.0.0.1:${process.env.PW_LOOKUP_PORT ?? 4180}`;
const contract = JSON.parse(await readFile(new URL("../fixtures/example/contract.json", import.meta.url), "utf8"));
const requirements = JSON.parse(await readFile(new URL("../../src/app/bundle-requirements.json", import.meta.url), "utf8"));
const get = async path => {
  const response = await fetch(`${origin}/aq${path}`);
  assert.equal(response.status, 200, path);
  return response;
};
const bootstrap = await (await get("/api/v1/bootstrap")).json();
assert.equal(bootstrap.api_version, "dashboard-read-1");
for (const name of requirements.required_capabilities) {
  assert(bootstrap.data.capabilities.some(cap => cap.name === name && cap.version === "1"), name);
}
for (const name of ["human.graph.read", "tasks.read"]) {
  assert(bootstrap.data.capabilities.some(cap => cap.name === name && cap.enabled), name);
}
const projects = await (await get("/api/v1/projects")).json();
const project = projects.data.items[0].id;
const tasks = await (await get(`/api/human/projects/${project}/tasks?limit=25`)).json();
assert.equal(tasks.contract, "human-graph-1");
assert.equal(tasks.project.id, project);
assert(tasks.data.items.length > 0);
const catalog = await (await get("/api/plugins")).json();
assert.deepEqual(catalog.plugins[0], { name: contract.name, version: contract.version,
  host_api: contract.dashboard.host_api, entry: "/aq/plugin-assets/example/index.js", commands: contract.dashboard.commands });
const module = await get(catalog.plugins[0].entry.slice(3));
assert.match(module.headers.get("content-type"), /javascript/);
assert.equal(await module.text(), await readFile(new URL("../fixtures/example/dashboard/index.js", import.meta.url), "utf8"));
assert.match(await (await get("/plugins/example/lookup/AQ-23")).text(), /\/aq\/src\/main.tsx/);
const key = randomUUID(), session = randomUUID();
const call = (mode, idempotencyKey = key) => fetch(`${origin}/aq/api/plugins/example/commands/ext.example.lookup`, {
  method: "POST", headers: { "Content-Type": "application/json", "X-AQ-Request": "1", Cookie: `lookup-mode=${mode}; lookup-session=${session}` },
  body: JSON.stringify({ project_id: project, idempotency_key: idempotencyKey, input: contract.input }),
});
assert.equal((await call("unknown")).status, 503);
const replay = await call("unknown"); assert.equal(replay.status, 200);
assert.deepEqual(await replay.json(), contract.response);
assert.equal((await call("viewer")).status, 403);
assert.equal((await call("unknown-always", randomUUID())).status, 503);
console.log("HTTP fixture smoke passed: bootstrap, projects, nonempty tasks, discovery, exact module bytes, nested SPA fallback, same-key replay and Viewer refusal (simulation only)");
