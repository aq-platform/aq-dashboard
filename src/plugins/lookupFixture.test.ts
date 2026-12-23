import contract from "../../tests/fixtures/example/contract.json";
import { expect, test } from "vitest";
import { createLookupProtocol, lookupCatalog, lookupProject, lookupOutcome } from "../../tests/support/lookup-protocol";

function request(key = "lookup-intent") {
  return new Request("http://localhost/aq/api/plugins/example/commands/ext.example.lookup", {
    method: "POST", headers: { "X-AQ-Request": "1", "Content-Type": "application/json" },
    body: JSON.stringify({ project_id: lookupProject, idempotency_key: key, input: { reference: "AQ-23" } }),
  });
}
test("S3 discovery advertises the exact example entry and listed command under the base", () => {
  expect(contract.protocol).toBe("aq.plugin/1");
  expect(lookupOutcome).toEqual(contract.response);
  expect(lookupCatalog("/aq").plugins[0]).toEqual({ name: "example", version: "1.0.0", host_api: 1,
    entry: "/aq/plugin-assets/example/index.js", commands: ["ext.example.lookup"] });
});
test("controlled unknown requires the same key, and isolates parallel browser sessions", async () => {
  const call = createLookupProtocol();
  expect((await call(request(), "unknown", "first")).status).toBe(503);
  expect((await call(request("new-intent"), "unknown", "first")).status).toBe(503);
  expect((await call(request(), "unknown", "second")).status).toBe(503);
  const replay = await call(request(), "unknown", "first");
  expect(replay.status).toBe(200); expect(await replay.json()).toEqual(lookupOutcome);
});
test("Viewer refusal precedes invocation and unknown can remain unresolved", async () => {
  const call = createLookupProtocol();
  expect((await call(request(), "viewer", "viewer")).status).toBe(403);
  for (let n = 0; n < 2; n++) expect((await call(request(), "unknown-always", "owner")).status).toBe(503);
});
test("fixture rejects missing mutation header and incorrect project/input", async () => {
  const call = createLookupProtocol();
  const missing = request(); missing.headers.delete("X-AQ-Request");
  expect((await call(missing, "owner", "owner")).status).toBe(400);
  const bad = new Request(request(), { body: JSON.stringify({ project_id: "unbound", idempotency_key: "intent", input: { reference: "OTHER" } }) });
  expect((await call(bad, "owner", "owner")).status).toBe(400);
});
