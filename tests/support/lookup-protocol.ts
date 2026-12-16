/** Dashboard side of the S3 wire contract. This is an HTTP simulation, not a plugin child. */
export const lookupProject = "00000000-0000-0000-0000-000000000001";
export const lookupOutcome = { outcome: "ok", output: { title: "Fixture AQ-23" } };
export type LookupMode = "owner" | "unknown" | "unknown-always" | "viewer";
export function lookupCatalog(base: string) {
  return { plugins: [
    { name: "example", version: "1.0.0", host_api: 1, entry: `${base}/plugin-assets/example/index.js`, commands: ["ext.example.lookup"] },
    { name: "broken", version: "1.0.0", host_api: 1, entry: `${base}/plugin-assets/broken/index.js`, commands: [] },
    { name: "future", version: "1.0.0", host_api: 2, entry: `${base}/plugin-assets/future/index.js`, commands: [] },
  ] };
}
export function createLookupProtocol() {
  const keys = new Set<string>();
  return async (request: Request, mode: LookupMode, session: string): Promise<Response> => {
    if (mode === "viewer") return Response.json({ error: "forbidden" }, { status: 403 });
    const body = await request.json();
    if (request.method !== "POST" || request.headers.get("X-AQ-Request") !== "1" ||
      body.project_id !== lookupProject || typeof body.idempotency_key !== "string" || !body.idempotency_key ||
      JSON.stringify(body.input) !== JSON.stringify({ reference: "AQ-23" })) {
      return Response.json({ error: "invalid_fixture_request" }, { status: 400 });
    }
    const key = JSON.stringify([session, body.project_id, body.idempotency_key]);
    const replay = keys.has(key);
    keys.add(key);
    if (mode === "unknown-always" || (mode === "unknown" && !replay)) {
      return Response.json({ error: "plugin_outcome_unknown" }, { status: 503 });
    }
    return Response.json(lookupOutcome);
  };
}
