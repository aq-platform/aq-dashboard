// Labelled fixture target for the release check. It stands in for an AQ human listener when no
// installation is available (CI, sandbox), so the check itself can be shown failing and passing.
// Every API body is a checked-in server artifact: dashboard-read-1 router fixtures
// (contracts/live/fixtures), server-serialized provider inventories (contracts/live/provider-accounts)
// and the pinned results-feedback protocol (contracts/pinned/results-feedback). Only installation
// facts are chosen here: which capabilities are enabled, the inventory, and the one existing result.
// It serves a "currently deployed" bundle the way AQ does (SPA index, hashed assets, manifest).
//
// node tests/release/fixture-target.mjs --bundle <dist> --inventory empty|seeded [--port 4290]
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({ options: {
  bundle: { type: "string" }, inventory: { type: "string", default: "seeded" }, port: { type: "string", default: "4290" },
} });
if (!options.bundle || !["empty", "seeded"].includes(options.inventory)) {
  throw new Error("Usage: fixture-target.mjs --bundle <dist> --inventory empty|seeded [--port N]");
}
const root = resolve(import.meta.dirname, "../..");
const json = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));
const bundle = resolve(options.bundle);
const manifestBytes = readFileSync(join(bundle, "dashboard-manifest.json"));
const manifest = JSON.parse(manifestBytes);

const bootstrap = json("contracts/live/fixtures/bootstrap.json");
const projects = json("contracts/live/fixtures/projects.json");
const overview = json("contracts/live/fixtures/overview.json");
const sessions = json("contracts/live/fixtures/sessions.json");
const inventory = json(`contracts/live/provider-accounts/fixtures/${options.inventory}.json`);
const valid = json("contracts/pinned/results-feedback/v1/fixtures/valid.json");
const compatibility = json("contracts/pinned/results-feedback/v1/fixtures/compatibility.json");
const required = json("src/app/bundle-requirements.json").required_capabilities;

// Installation facts: the capabilities this fixture installation enables.
const ENABLED = new Set(["dashboard.overview", "sessions.read", "projects.read", "status.read", "workers.read",
  "providers.configured.read", "results.read"]);
const advertised = new Map(bootstrap.data.capabilities.map((capability) => [capability.name, capability]));
for (const name of required) if (!advertised.has(name)) advertised.set(name, { enabled: false, name, reason: "Not enabled in this fixture installation", version: "1" });
for (const [name, capability] of advertised) {
  const enabled = ENABLED.has(name);
  advertised.set(name, enabled ? { enabled, name, version: capability.version } : { ...capability, enabled, reason: capability.reason ?? "Not enabled in this fixture installation" });
}
const digest = `sha256:${createHash("sha256").update(manifestBytes).digest("hex")}`;
const bootstrapBody = { ...bootstrap, data: { ...bootstrap.data, capabilities: [...advertised.values()],
  product: { ...bootstrap.data.product, dashboard_digest: digest } } };

// One existing result in the first fixture project whose summary carries a preview link.
const PREVIEW_URL = "https://preview.fixture.invalid/release-check";
const detail = structuredClone(valid.find((fixture) => fixture.type === "Detail").value);
const project = projects.data.items[0].id;
detail.result.project_id = project;
detail.revision.summary = `Fixture result · preview at ${PREVIEW_URL}`;
const commentsPage = valid.find((fixture) => fixture.type === "CommentsPage").value;
const readEnvelope = (data, scope) => ({ ...compatibility.read, data, scope });
const results = {
  feed: (scope) => readEnvelope({ items: [detail], next_cursor: null }, scope),
  detail: () => readEnvelope(detail, { kind: "project", project_id: project }),
  comments: () => readEnvelope({ ...commentsPage, items: [] }, { kind: "project", project_id: project }),
};


function scopeOf(url) {
  const id = url.searchParams.get("project_id") ?? url.searchParams.get("scope")?.replace(/^project:/, "");
  return id ? { kind: "project", project_id: id } : { kind: "all_authorized" };
}
function api(url) {
  const path = url.pathname;
  if (path === "/api/v1/bootstrap") return bootstrapBody;
  if (path === "/api/v1/projects") return projects;
  if (path === "/api/v1/overview") return { ...overview, scope: scopeOf(url) };
  if (path === "/api/v1/sessions") return { ...sessions, scope: scopeOf(url) };
  if (path === "/api/human/provider-accounts") return inventory;
  if (path === "/api/status") return { status: "ok" };
  if (path === "/api/workers") return [];
  if (path === "/api/v1/results") return results.feed(scopeOf(url));
  if (/^\/api\/v1\/results\/[^/]+\/revisions\/[^/]+\/comments$/.test(path)) return results.comments();
  if (/^\/api\/v1\/results\/[^/]+\/revisions\/[^/]+$/.test(path)) return results.detail();
  return undefined;
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".ico": "image/x-icon", ".webp": "image/webp", ".jpg": "image/jpeg" };
const send = (response, status, type, body) => { response.writeHead(status, { "content-type": type, "cache-control": "no-store" }); response.end(body); };

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://fixture");
  if (url.pathname.startsWith("/api/") || url.pathname === "/healthz" || url.pathname === "/readyz") {
    if (request.method !== "GET" && request.method !== "HEAD") return send(response, 405, "application/json", JSON.stringify({ error: "read_only_fixture" }));
    if (url.pathname === "/healthz" || url.pathname === "/readyz") return send(response, 200, "application/json", JSON.stringify({ status: "ok" }));
    const body = api(url);
    if (body === undefined) {
      console.log(`fixture-target: unhandled ${request.method} ${url.pathname}`);
      return send(response, 404, "application/json", JSON.stringify({ error: "not_found" }));
    }
    return send(response, 200, "application/json", JSON.stringify(body));
  }
  if (url.pathname === "/dashboard-manifest.json") return send(response, 200, "application/json", manifestBytes);
  const name = url.pathname.slice(1);
  if (name.startsWith("assets/")) {
    if (!Object.hasOwn(manifest.files, name)) return send(response, 404, "text/plain", "not found");
    return send(response, 200, TYPES[extname(name)] ?? "application/octet-stream", readFileSync(join(bundle, name)));
  }
  return send(response, 200, TYPES[".html"], readFileSync(join(bundle, "index.html")));
});
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  server.listen(Number(options.port), "127.0.0.1", () => {
    console.log(`fixture-target: serving ${options.inventory} inventory, deployed bundle ${manifest.source?.revision ?? "unknown"} on http://127.0.0.1:${options.port}`);
  });
}
