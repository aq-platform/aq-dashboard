// Read-only dashboard release check (docs/release-preflight.md).
//
// Before the switch, stage a candidate bundle in the browser against the target's real API:
//   node scripts/release-preflight.mjs --target https://aq.example --bundle dist --result <id>/<revision>
// After the switch, check the bundle the target now serves:
//   node scripts/release-preflight.mjs --target https://aq.example --live --expect-digest sha256:<hex> --result <id>/<revision>
// Labelled fixture target (no installation needed; API bodies from checked-in server artifacts):
//   node scripts/release-preflight.mjs --fixture seeded|empty --bundle dist [--deployed <dist>]
//
// Exit status 0 only when every route check passed. Only GET/HEAD requests are allowed through.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({ options: {
  target: { type: "string", default: process.env.AQ_RELEASE_TARGET_URL },
  bundle: { type: "string" },
  live: { type: "boolean", default: false },
  "expect-digest": { type: "string", default: process.env.AQ_RELEASE_EXPECT_DIGEST },
  result: { type: "string", default: process.env.AQ_RELEASE_RESULT },
  "no-result": { type: "boolean", default: false },
  "preview-prefix": { type: "string", default: process.env.AQ_RELEASE_PREVIEW_PREFIX },
  "headers-file": { type: "string", default: process.env.AQ_RELEASE_HEADERS_FILE },
  "storage-state": { type: "string", default: process.env.AQ_RELEASE_STORAGE_STATE },
  fixture: { type: "string" },
  deployed: { type: "string" },
} });
const fail = (message) => { console.error(`release-preflight: ${message}`); process.exit(2); };
if (options.live === !!options.bundle) fail("pass exactly one of --bundle <dir> (candidate, before the switch) or --live (after the switch)");
if (options.fixture && !["empty", "seeded"].includes(options.fixture)) fail("--fixture must be empty or seeded");
if (!options.fixture && !options.target) fail("--target (or AQ_RELEASE_TARGET_URL) must name the target AQ human listener");
if (options["expect-digest"] && !/^sha256:[a-f0-9]{64}$/.test(options["expect-digest"])) fail("--expect-digest must be sha256:<64 hex>");
if (options.bundle) {
  const manifest = JSON.parse(readFileSync(join(resolve(options.bundle), "dashboard-manifest.json"), "utf8"));
  console.log(`release-preflight: candidate ${manifest.version} from ${manifest.source?.revision ?? "unknown"}${manifest.source?.dirty ? " (dirty)" : ""}, ${Object.keys(manifest.files ?? {}).length} files`);
}

let fixture = null;
let target = options.target;
let result = options.result;
if (options.fixture) {
  const port = await freePort();
  const deployed = resolve(options.deployed ?? options.bundle ?? fail("--fixture --live needs --deployed <dir>"));
  fixture = spawn(process.execPath, ["tests/release/fixture-target.mjs", "--bundle", deployed, "--inventory", options.fixture, "--port", String(port)], { stdio: ["ignore", "inherit", "inherit"] });
  target = `http://127.0.0.1:${port}`;
  const detail = JSON.parse(readFileSync("contracts/pinned/results-feedback/v1/fixtures/valid.json", "utf8")).find((entry) => entry.type === "Detail").value;
  result ??= `${detail.result.id}/${detail.revision.revision}`;
  options["preview-prefix"] ??= "https://preview.fixture.invalid/";
  console.log(`release-preflight: FIXTURE TARGET ${target} (${options.fixture} inventory; not an AQ installation)`);
  await waitFor(`${target}/api/v1/bootstrap`);
}
if (!result && !options["no-result"]) fail("--result <result id>/<revision> (or AQ_RELEASE_RESULT) names an existing result with a preview link; pass --no-result to skip that route explicitly");

const env = { ...process.env, AQ_RELEASE_TARGET_URL: target };
for (const name of ["AQ_RELEASE_BUNDLE_DIR", "AQ_RELEASE_EXPECT_DIGEST", "AQ_RELEASE_RESULT", "AQ_RELEASE_PREVIEW_PREFIX", "AQ_RELEASE_HEADERS_FILE", "AQ_RELEASE_STORAGE_STATE"]) delete env[name];
if (options.bundle) env.AQ_RELEASE_BUNDLE_DIR = resolve(options.bundle);
if (options["expect-digest"]) env.AQ_RELEASE_EXPECT_DIGEST = options["expect-digest"];
if (result) env.AQ_RELEASE_RESULT = result;
if (options["preview-prefix"]) env.AQ_RELEASE_PREVIEW_PREFIX = options["preview-prefix"];
if (options["headers-file"]) env.AQ_RELEASE_HEADERS_FILE = resolve(options["headers-file"]);
if (options["storage-state"]) env.AQ_RELEASE_STORAGE_STATE = resolve(options["storage-state"]);

const status = await new Promise((done) => {
  const child = spawn("pnpm", ["exec", "playwright", "test", "--config", "playwright.release.config.ts"], { env, stdio: "inherit" });
  child.on("exit", (code, signal) => done(code ?? (signal ? 1 : 0)));
});
fixture?.kill();
console.log(status === 0
  ? `release-preflight: PASSED (${options.live ? "live bundle" : "candidate"} against ${target})`
  : `release-preflight: FAILED (${options.live ? "live bundle" : "candidate"} against ${target}); do not switch to this bundle`);
process.exit(status);

async function freePort() {
  return new Promise((done, reject) => {
    const server = createServer().listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => done(port)); }).on("error", reject);
  });
}
async function waitFor(url) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(url)).ok) return; } catch { /* starting */ }
    await new Promise((done) => setTimeout(done, 100));
  }
  fixture?.kill();
  fail("fixture target did not start");
}
