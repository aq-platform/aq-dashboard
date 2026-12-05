import { readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Read-only release check (docs/release-preflight.md); run it through scripts/release-preflight.mjs.
// AQ_RELEASE_TARGET_URL names the target AQ human listener. AQ_RELEASE_BUNDLE_DIR stages a candidate
// bundle in the browser; without it the check runs against the bundle the target serves.
// Traces, screenshots and videos stay off: they would retain API bodies with provider references.
const target = process.env.AQ_RELEASE_TARGET_URL;
if (!target || !/^https?:\/\/[^/?#@]+\/?$/.test(target)) throw new Error("AQ_RELEASE_TARGET_URL must be an http(s) origin without credentials, path, query or fragment");
// No page snapshot in failure context files: page text can include provider references.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";
const headersFile = process.env.AQ_RELEASE_HEADERS_FILE;
const extraHTTPHeaders = headersFile ? JSON.parse(readFileSync(headersFile, "utf8")) as Record<string, string> : undefined;

export default defineConfig({
  testDir: "tests/release",
  testMatch: "**/*.spec.ts",
  outputDir: "test-results/release",
  workers: 1,
  retries: 0,
  timeout: 120_000,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: target,
    extraHTTPHeaders,
    storageState: process.env.AQ_RELEASE_STORAGE_STATE || undefined,
    trace: "off",
    screenshot: "off",
    video: "off",
  },
});
