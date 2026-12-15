import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";

// Read-only release check (docs/release-preflight.md). It loads a dashboard bundle in a real
// browser against the target AQ server's real API reads and checks the routes users land on.
// - Candidate mode (AQ_RELEASE_BUNDLE_DIR set): the browser is served the staged candidate's
//   index.html and assets from disk; every /api, /healthz and /readyz request still goes to the
//   target. Run before switching bundles.
// - Live mode (unset): the bundle the target already serves, after the switch.
// Only GET/HEAD requests leave the browser; anything else is blocked and fails the check, so it can
// never reload credentials, approve owner decisions or mutate state. Failures carry a bounded,
// route-specific reason with the server and bundle revisions, never page text or provider references.

const target = new URL(process.env.AQ_RELEASE_TARGET_URL!);
const bundleDir = process.env.AQ_RELEASE_BUNDLE_DIR ? resolve(process.env.AQ_RELEASE_BUNDLE_DIR) : null;
const expectedDigest = process.env.AQ_RELEASE_EXPECT_DIGEST ?? null;
const resultRef = process.env.AQ_RELEASE_RESULT ?? "";
const previewPrefix = process.env.AQ_RELEASE_PREVIEW_PREFIX ?? null;
const SETTLE_MS = 30_000;

type Capability = { name: string; enabled: boolean };
type Target = { server: string; bundle: string; capabilities: Capability[] };
const isApi = (path: string) => path === "/api" || path.startsWith("/api/") || path === "/healthz" || path === "/readyz";
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const bounded = (value: unknown, max = 80) => String(value ?? "unknown").replace(/[^\w .:@/+'-]/g, "?").slice(0, max);
const GATES = /^(Dashboard update required|Can't reach AQ|Access denied|Access not confirmed|Sign in required)$/;

/** Staged candidate: manifest-listed files only, each checked against its manifest digest. */
function stage(dir: string) {
  const manifestBytes = readFileSync(join(dir, "dashboard-manifest.json"));
  const manifest = JSON.parse(manifestBytes.toString("utf8")) as { files: Record<string, { sha256: string; bytes: number }>; source?: { revision?: string; dirty?: boolean } };
  const files = new Map<string, Buffer>();
  for (const [name, entry] of Object.entries(manifest.files)) {
    const bytes = readFileSync(join(dir, name));
    if (sha256(bytes) !== entry.sha256 || bytes.length !== entry.bytes) throw new Error(`candidate bundle digest mismatch: ${bounded(name)}`);
    files.set(name, bytes);
  }
  if (!files.has("index.html")) throw new Error("candidate bundle has no index.html");
  files.set("dashboard-manifest.json", manifestBytes);
  return { files, digest: `sha256:${sha256(manifestBytes)}`, revision: `${bounded(manifest.source?.revision, 40)}${manifest.source?.dirty ? "+dirty" : ""}` };
}
const candidate = bundleDir ? stage(bundleDir) : null;
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".ico": "image/x-icon", ".webp": "image/webp", ".jpg": "image/jpeg" };

let info: Target;
const blocked: string[] = [];

test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: target.origin, extraHTTPHeaders: test.info().project.use.extraHTTPHeaders,
    storageState: test.info().project.use.storageState as string | undefined });
  try {
    const response = await request.get("/api/v1/bootstrap");
    if (!response.ok()) throw new Error(`target bootstrap: HTTP ${response.status()}`);
    const bootstrap = await response.json();
    const product = bootstrap?.data?.product ?? {};
    let bundle: string;
    if (candidate) bundle = `candidate ${candidate.revision} (${candidate.digest.slice(0, 19)})`;
    else {
      const served = await request.get("/dashboard-manifest.json");
      if (!served.ok()) throw new Error(`target dashboard manifest: HTTP ${served.status()}`);
      const bytes = await served.body();
      const manifest = JSON.parse(bytes.toString("utf8"));
      const digest = `sha256:${sha256(bytes)}`;
      bundle = `live ${bounded(manifest?.source?.revision, 40)} (${digest.slice(0, 19)})`;
      if (expectedDigest && digest !== expectedDigest) throw new Error(`live bundle is ${bundle}, expected ${bounded(expectedDigest, 19)}`);
      if (product.dashboard_digest !== undefined && product.dashboard_digest !== null && product.dashboard_digest !== digest) {
        throw new Error(`server reports dashboard ${bounded(product.dashboard_digest, 19)} but serves ${digest.slice(0, 19)}`);
      }
    }
    info = { server: `${bounded(product.version, 40)} at ${target.origin}`, bundle, capabilities: bootstrap?.data?.capabilities ?? [] };
    console.log(`release-check: server ${info.server}; bundle ${info.bundle}`);
  } finally {
    await request.dispose();
  }
});

test.beforeEach(async ({ context }) => {
  test.info().annotations.push({ type: "server", description: info.server }, { type: "bundle", description: info.bundle });
  await guard(context);
});

test.afterEach(() => {
  const requests = blocked.splice(0);
  if (requests.length) throw new Error(`blocked ${requests.length} non-read request(s): ${requests.slice(0, 3).join(", ")} (server ${info.server}; bundle ${info.bundle})`);
});

async function guard(context: BrowserContext) {
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET" && request.method() !== "HEAD") {
      blocked.push(`${request.method()} ${bounded(url.pathname, 60)}`);
      return route.abort("blockedbyclient");
    }
    if (url.origin !== target.origin || isApi(url.pathname) || !candidate) return route.fallback();
    const name = url.pathname.slice(1);
    const body = name === "dashboard-manifest.json" || name.startsWith("assets/") ? candidate.files.get(name) : candidate.files.get("index.html");
    if (!body) return route.fulfill({ status: 404, contentType: "text/plain", body: "not in candidate bundle" });
    const type = name.startsWith("assets/") || name === "dashboard-manifest.json" ? TYPES[extname(name)] ?? "application/octet-stream" : TYPES[".html"]!;
    return route.fulfill({ status: 200, contentType: type, body, headers: { "cache-control": "no-store" } });
  });
  // Terminal and event sockets are not part of this check; refuse them so nothing can be written.
  await context.routeWebSocket(/.*/, (socket) => socket.close({ code: 1008, reason: "release check is read-only" }));
}

const enabled = (name: string) => info.capabilities.some((capability) => capability.name === name && capability.enabled);

/** Runs one route's checks; any failure is rethrown as a bounded route-specific reason. */
async function check(route: string, page: Page, steps: (step: (reason: string, assertion: () => Promise<unknown>) => Promise<void>) => Promise<void>) {
  const errors: string[] = [];
  page.on("pageerror", () => errors.push("uncaught page error"));
  const step = async (reason: string, assertion: () => Promise<unknown>) => {
    try {
      await assertion();
    } catch {
      const gate = await gateHeading(page).first().textContent({ timeout: 1_000 }).catch(() => null);
      const shown = gate ? `; page shows "${bounded(gate, 40)}"` : errors.length ? `; ${errors[0]}` : "";
      // Close the pages first so Playwright's failure context records no page text (provider references).
      await Promise.all(page.context().pages().map((open) => open.close().catch(() => undefined)));
      throw new Error(`${route}: ${reason}${shown} (server ${info.server}; bundle ${info.bundle})`);
    }
  };
  await steps(step);
}

const gateHeading = (page: Page) => page.getByRole("heading", { level: 1, name: GATES });
/** Waits until the route's own content or a session gate is visible, then requires the content. */
async function landed(page: Page, content: Locator) {
  await expect(content.or(gateHeading(page)).first()).toBeVisible({ timeout: SETTLE_MS });
  await expect(content).toBeVisible({ timeout: 1_000 });
}
/** Waits for the route's reads to finish, then for the final rendered state to hold. */
async function settle(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: SETTLE_MS }).catch(() => undefined);
}
async function noGate(page: Page) {
  await expect(gateHeading(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: /^Connected$/ })).toBeVisible();
}

test("overview renders with live reads", async ({ page }) => {
  await check("/overview", page, async (step) => {
    await page.goto("/overview");
    await step("Overview heading did not render", () => landed(page, page.getByRole("heading", { level: 1, name: "Overview" })));
    await settle(page);
    await step("dashboard did not stay connected after its reads settled", () => noGate(page));
    await step("Overview heading did not survive the settled reads", () => expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible());
    await step("Overview work counts did not render", () => expect(page.getByRole("list", { name: "Work counts" }).getByRole("listitem")).toHaveCount(4));
    await step("Overview work in motion did not render", () => expect(page.getByRole("region", { name: "Work in motion", exact: true })).toBeVisible());
  });
});

test("provider settings show the target's inventory", async ({ page, request }) => {
  await check("/settings?tab=providers", page, async (step) => {
    const readable = enabled("providers.configured.read");
    let accounts: { profiles?: unknown[]; credential_profiles?: number }[] = [];
    if (readable) {
      const response = await request.get("/api/human/provider-accounts");
      await step(`provider inventory read failed with HTTP ${response.status()}`, async () => expect(response.ok()).toBe(true));
      accounts = (await response.json())?.accounts ?? [];
    }
    await page.goto("/settings?tab=providers");
    const panel = page.getByRole("tabpanel", { name: "Providers" });
    await step("Providers tab did not render", () => landed(page, panel.getByRole("heading", { name: "Providers", exact: true })));
    await settle(page);
    await step("dashboard did not stay connected after its reads settled", () => noGate(page));
    if (!readable) {
      await step("unavailable provider accounts were not explained", () => expect(panel.getByText(/^Provider accounts unavailable/)).toBeVisible());
      return;
    }
    if (accounts.length === 0) {
      await step("empty inventory did not show its empty state", () => expect(panel.getByText("No provider accounts configured.", { exact: true })).toBeVisible({ timeout: SETTLE_MS }));
      await step("empty inventory showed account rows", () => expect(panel.getByRole("list", { name: "Provider accounts" })).toHaveCount(0));
      return;
    }
    const rows = panel.getByTestId("provider-account");
    await step(`inventory list did not show ${accounts.length} account(s)`, () => expect(rows).toHaveCount(accounts.length, { timeout: SETTLE_MS }));
    // Grouping by provider changes display order. Keep failure messages free of account names.
    for (const summary of await panel.locator("details:not([open])").filter({ has: page.getByTestId("provider-account") }).locator("summary").all()) {
      await step("account details did not open", () => summary.click());
    }
    for (const [index, account] of accounts.entries()) {
      const row = panel.locator(`[data-inventory-index="${index}"]`);
      const profiles = Array.isArray(account.profiles) ? account.profiles.length : null;
      if (profiles === null) {
        await step(`account ${index + 1} did not show its profile count`, () => expect(row.getByText(/^\d+ credential profiles?$/)).toBeVisible());
        continue;
      }
      const reload = row.getByRole("button", { name: /^Reload / });
      await step(`account ${index + 1} did not show ${profiles} profile Reload control(s)`, () => expect(reload).toHaveCount(profiles));
      for (let control = 0; control < profiles; control++) {
        await step(`account ${index + 1} profile ${control + 1} Reload control is not visible`, () => expect(reload.nth(control)).toBeVisible());
      }
    }
  });
});

test("configured existing result shows its preview link", async ({ page }) => {
  test.skip(!resultRef, "AQ_RELEASE_RESULT is not configured (format: <result id>/<revision>)");
  const [resultId, revision] = resultRef.split("/");
  await check("/results/<configured>", page, async (step) => {
    await step("results.read is not enabled for this principal", async () => expect(enabled("results.read")).toBe(true));
    await step("AQ_RELEASE_RESULT must be <result id>/<revision>", async () => expect(resultId && revision && /^[\w-]+$/.test(resultId) && /^[\w-]+$/.test(revision)).toBeTruthy());
    await page.goto(`/results/${resultId}/revisions/${revision}`);
    const card = page.getByRole("article", { name: `Result ${resultId}` });
    await step("configured result did not render", () => landed(page, card));
    await settle(page);
    await step("dashboard did not stay connected after its reads settled", () => noGate(page));
    await step("configured result is not the selected result", () => expect(card.locator("footer button[aria-pressed]").first()).toHaveAttribute("aria-pressed", "true"));
    const links = card.locator("a[href^='http://'], a[href^='https://']");
    await step("configured result has no preview link", () => expect(links.first()).toBeVisible());
    if (previewPrefix) {
      const hrefs = await links.evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute("href") ?? ""));
      await step("no preview link matches AQ_RELEASE_PREVIEW_PREFIX", async () => expect(hrefs.some((href) => href.startsWith(previewPrefix))).toBe(true));
    }
  });
});
