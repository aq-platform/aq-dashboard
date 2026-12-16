import { defineConfig, devices } from "@playwright/test";

// PW_PORT runs a second suite beside another dev server (which may hold 4178).
const LOOKUP_PORT = Number(process.env.PW_LOOKUP_PORT ?? 4180);
const PORT = Number(process.env.PW_PORT ?? 4178);

const ignored = ["**/live/**", "**/visual/**", "**/workspace/**", "**/release/**"];

export default defineConfig({
  testDir: "tests",
  testIgnore: ignored,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", testIgnore: [...ignored, "**/plugin-lookup.spec.ts"], use: { ...devices["Desktop Chrome"] } },
    { name: "plugin-base", testMatch: "plugin-dashboard.spec.ts", use: { ...devices["Desktop Chrome"], baseURL: `http://127.0.0.1:${PORT + 1}` } },
    { name: "plugin-lookup", testMatch: "plugin-lookup.spec.ts", use: { ...devices["Desktop Chrome"], baseURL: `http://127.0.0.1:${LOOKUP_PORT}/aq/` } },
  ],
  webServer: [{
    command: "node tests/support/lookup-server.mjs",
    url: `http://127.0.0.1:${LOOKUP_PORT}/healthz`,
    reuseExistingServer: false,
  }, {
    command: `pnpm exec vite --mode mock --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
  }, {
    command: `pnpm exec vite --mode mock --base /aq/ --host 127.0.0.1 --port ${PORT + 1} --strictPort`,
    url: `http://127.0.0.1:${PORT + 1}/aq/`,
    reuseExistingServer: !process.env.CI,
  }],
});
