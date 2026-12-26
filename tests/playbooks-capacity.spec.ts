import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
];

async function expectClean(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

for (const vp of VIEWPORTS) {
  test.describe(`${vp.name} ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("driver capacity panel renders /api/playbooks/status .capacity cleanly", async ({ page }, testInfo) => {
      await page.addInitScript(() => {
        const wrap = (inner: typeof fetch): typeof fetch => async (input, init) => {
          const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
          if (url.pathname === "/api/playbooks/status") {
            const now = Date.UTC(2026, 9, 31, 12, 0, 0);
            return new Response(JSON.stringify({
              server_time_ms: now,
              capacity: {
                last_quantum_exhausted: true,
                exhausted_quanta: 3,
                last_exhausted_at_ms: now - 60_000,
                last_exhausted_reason: "the driver gate, held by a manual admission",
              },
            }), { status: 200, headers: { "content-type": "application/json" } });
          }
          return inner(input, init);
        };
        let current = wrap(window.fetch.bind(window));
        Object.defineProperty(window, "fetch", { configurable: true, get: () => current, set: (v: typeof fetch) => { current = wrap(v); } });
      });
      await page.goto("/playbooks?view=runs");
      const panel = page.getByRole("region", { name: "Driver capacity" });
      await expect(panel).toBeVisible({ timeout: 30_000 });
      await expect(panel).toContainText("Exhausted");
      await expect(panel).toContainText("3");
      await expect(panel).toContainText("1m ago");
      await expect(panel).toContainText("the driver gate, held by a manual admission");
      expect(await panel.innerText()).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
      await panel.scrollIntoViewIfNeeded();
      await expectClean(page);
      await page.screenshot({ path: testInfo.outputPath(`capacity-${vp.name}.png`), fullPage: true });
    });
  });
}

test("read_capacity retries after Retry-After without disabling Start run", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    // Keep the refusal observable even when startup takes longer than Retry-After.
    // Recovery still happens through the scheduled retry, once the test releases capacity.
    let readCapacityBusy = true;
    window.addEventListener("release-read-capacity", () => { readCapacityBusy = false; });
    const wrap = (inner: typeof fetch): typeof fetch => async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
      if (url.pathname === "/api/playbooks/inspection/runs" && readCapacityBusy) {
        return new Response(JSON.stringify({
          code: "playbook_capacity_exhausted",
          disposition: "refused",
          retryable: true,
          reason: "read_capacity",
          message: "Playbook read capacity is busy.",
        }), { status: 429, headers: { "content-type": "application/json", "Retry-After": "1" } });
      }
      return inner(input, init);
    };
    let current = wrap(window.fetch.bind(window));
    Object.defineProperty(window, "fetch", { configurable: true, get: () => current, set: (v: typeof fetch) => { current = wrap(v); } });
  });
  await page.goto("/playbooks?view=runs");
  const roster = page.getByRole("region", { name: "Recent runs" });
  await expect(roster.getByText("Playbook read capacity is busy, retrying automatically…")).toBeVisible({ timeout: 15_000 });
  await expect(roster.getByText(/could not be loaded/i)).toHaveCount(0);
  await expect(roster.getByRole("button", { name: "Start run" })).toBeEnabled({ timeout: 15_000 });
  await expect(roster.getByText("Playbook read capacity is busy, retrying automatically…")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("release-read-capacity")));
  await expect(roster.getByRole("list", { name: "Playbook runs" })).toBeVisible({ timeout: 15_000 });
  await expect(roster.getByText("Playbook read capacity is busy, retrying automatically…")).toHaveCount(0);
});

test("run_capacity refusal on Start run keeps runs loaded and retries after Retry-After", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    let starts = 0;
    const wrap = (inner: typeof fetch): typeof fetch => async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
      if (url.pathname === "/api/v1/actions" && init?.method === "POST" && ++starts === 1) {
        return new Response(JSON.stringify({
          code: "playbook_capacity_exhausted",
          disposition: "refused",
          retryable: true,
          reason: "run_capacity",
          message: "Playbook run capacity is busy.",
        }), { status: 429, headers: { "content-type": "application/json", "Retry-After": "1" } });
      }
      return inner(input, init);
    };
    let current = wrap(window.fetch.bind(window));
    Object.defineProperty(window, "fetch", { configurable: true, get: () => current, set: (v: typeof fetch) => { current = wrap(v); } });
  });
  await page.goto("/playbooks?view=runs");
  const roster = page.getByRole("region", { name: "Recent runs" });
  const runsList = roster.getByRole("list", { name: "Playbook runs" });
  await expect(runsList).toBeVisible({ timeout: 30_000 });
  const start = roster.getByRole("button", { name: "Start run" });
  await expect(start).toBeEnabled({ timeout: 30_000 });
  await start.click();
  const dialog = page.getByRole("dialog", { name: "Start run" });
  await dialog.getByRole("button", { name: "Submit" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Run capacity is busy, retrying automatically…", { timeout: 10_000 });
  await expect(dialog.getByText(/Outcome unknown/)).toHaveCount(0);
  await expect(runsList).toBeVisible();
  await expect(dialog.getByRole("status")).toHaveText("Run start confirmed", { timeout: 15_000 });
});
