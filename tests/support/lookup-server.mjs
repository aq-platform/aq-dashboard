// Local HTTP fixture: real dynamic imports, routing and fetch; no browser interception.
// General dashboard reads reuse the repository's labelled protocol fixtures on the server.
import { createServer as createHttpServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { getResponse } from "msw";

const port = Number(process.env.PW_LOOKUP_PORT ?? 4180);
const base = "/aq";
const vite = await createServer({ mode: "development", base: `${base}/`, server: { middlewareMode: true },
  cacheDir: "/tmp/aq-e1-vite-cache" });
const { handlersFor } = await vite.ssrLoadModule("/src/mocks/handlers.ts");
const { createLookupProtocol, lookupCatalog } = await vite.ssrLoadModule("/tests/support/lookup-protocol.ts");
const command = createLookupProtocol();
const requirements = JSON.parse(await readFile(new URL("../../src/app/bundle-requirements.json", import.meta.url), "utf8"));
const bootstrapContract = JSON.parse(await readFile(new URL("../../contracts/live/fixtures/bootstrap.json", import.meta.url), "utf8")).data.contracts;
const handlers = handlersFor(null, { fixtures: true });
// Relative MSW paths normally resolve against window.location. Here they run on
// the HTTP server, so give them the explicit listener origin instead.
for (const handler of handlers) {
  if (typeof handler.info.path === "string" && handler.info.path.startsWith("/")) {
    handler.info.path = `http://127.0.0.1:${port}${handler.info.path}`;
  }
}
const server = createHttpServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url, `http://127.0.0.1:${port}`);
    const path = url.pathname.slice(base.length);
    let response;
    if (url.pathname === "/healthz") response = Response.json({ fixture: "example" });
    else if (url.pathname.startsWith(`${base}/plugin-assets/`)) {
      if (path === "/plugin-assets/example/index.js") response = new Response(
        await readFile(new URL("../fixtures/example/dashboard/index.js", import.meta.url)),
        { headers: { "Content-Type": "text/javascript", "Cache-Control": "no-cache", ETag: '"example-1"' } });
      else if (path === "/plugin-assets/broken/index.js") response = new Response(
        'export function register() { throw new Error("Broken fixture neighbor"); }', { headers: { "Content-Type": "text/javascript" } });
      else response = new Response("Unsupported plugin must never load", { status: 500 });
    } else if (path.startsWith("/api/")) {
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const request = new Request(`${url.origin}${path}${url.search}`, { method: incoming.method, headers: incoming.headers,
        ...(!["GET", "HEAD"].includes(incoming.method) && { body: Buffer.concat(chunks) }) });
      if (path === "/api/plugins") response = Response.json(lookupCatalog(base));
      else if (path === "/api/plugins/example/commands/ext.example.lookup") {
        const cookie = incoming.headers.cookie ?? "";
        const mode = /lookup-mode=([^;]+)/.exec(cookie)?.[1] ?? "owner";
        const session = /lookup-session=([^;]+)/.exec(cookie)?.[1] ?? "default";
        response = await command(request, mode, session);
      } else {
        response = await getResponse(handlers, request) ?? Response.json({ error: "not_found" }, { status: 404 });
        // These general-read fixtures predate dashboard-read-1. The development
        // app has no browser mock mode: present the current envelope explicitly.
        if (response.headers.get("content-type")?.includes("application/json")) {
          const body = await response.json();
          if (body.api_version === "proposed-0") body.api_version = "dashboard-read-1";
          if (path === "/api/v1/bootstrap") {
            body.data.contracts = bootstrapContract;
            body.data.principal.display_name = (incoming.headers.cookie ?? "").includes("lookup-mode=viewer") ? "Fixture Viewer" : "Fixture Owner";
            const names = new Set(body.data.capabilities.map(cap => cap.name));
            for (const name of requirements.required_capabilities) if (!names.has(name)) {
              body.data.capabilities.push({ name, version: "1", enabled: false, reason: "Not enabled in the lookup fixture" });
            }
          }
          response = Response.json(body, { status: response.status });
        }
      }
    }
    if (response) {
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } else vite.middlewares(incoming, outgoing);
  } catch (error) {
    console.error(error);
    outgoing.writeHead(500); outgoing.end("Lookup fixture failed");
  }
});
server.listen(port, "127.0.0.1", () => console.log(`Example fixture: http://127.0.0.1:${port}${base}/`));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, async () => { await vite.close(); server.close(); });
