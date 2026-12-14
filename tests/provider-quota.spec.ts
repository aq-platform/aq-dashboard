import { expect, test, type Page } from "@playwright/test";
import usage from "../contracts/pinned/provider-usage/multiple-pools.json" with { type: "json" };
import type { ProviderUsageEnvelope } from "../src/api/wire/overview";

async function fourAccounts(page: Page) {
  const fixture = structuredClone(usage) as ProviderUsageEnvelope;
  const antigravity = fixture.data[2]!;
  antigravity.provider_id = "google";
  antigravity.account_label = antigravity.account_ref = "owner-antigravity";
  antigravity.antigravity_quota_pools![0]!.label = "Gemini Models";
  antigravity.antigravity_quota_pools![1]!.label = "Claude and GPT models";
  const local = structuredClone(fixture.data[0]!);
  local.provider_id = "ollama";
  local.account_label = local.account_ref = "local-ollama";
  local.preferred_window_id = "unlimited";
  local.windows = [{ ...local.windows[0]!, id: "unlimited", label: "Unlimited", used_percent: 0, starts_at: null, resets_at: null }];
  fixture.data.splice(1, 0, local);
  await page.addInitScript(body => {
    let inner = window.fetch.bind(window);
    const outer: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
      const response = await inner(input, init);
      if (url.pathname !== "/api/v1/provider-usage") return response;
      const original = await response.json();
      return Response.json({ ...body, api_version: original.api_version });
    };
    Object.defineProperty(window, "fetch", { configurable: true, get: () => outer, set: (value: typeof fetch) => { inner = value; } });
  }, fixture);
}

for (const width of [1440, 768, 390, 320]) {
  test(`unlimited local Ollama and measured Antigravity pools at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 900 });
    await fourAccounts(page);
    await page.goto("/overview");
    const summary = page.getByRole("banner").locator("summary");
    await expect(summary.getByText("0% used", { exact: true })).toBeVisible();
    await expect(summary.getByText("Unlimited · 100% available")).toBeVisible();
    await expect(summary.getByText("2 quota pools")).toBeVisible();
    await expect(summary.getByText("42% used")).toBeVisible();
    await expect(summary.getByText("85% used")).toBeVisible();
    await expect(page.getByRole("heading", {name: "Overview", exact: true})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: info.outputPath(`quota-summary-${width}.png`) });
    await summary.press("Enter");
    const details = page.getByRole("region", { name: "Provider usage (account-wide)" });
    const local = details.getByTestId("quota-primary").filter({ hasText: "Unlimited" });
    await expect(local).toHaveText(/0% used.*Unlimited · 100% available/);
    await expect(local).not.toContainText(/reset|updated|ago|stale/i);
    await expect(details.getByText("Unlimited quota", { exact: true })).toBeVisible();
    await expect(details.getByRole("slider", { name: "ollama concurrent agents" })).toBeVisible();
    const pools = details.getByRole("list", { name: "owner-antigravity quota pools" });
    await expect(pools).toContainText("Gemini Models");
    await expect(pools).toContainText("Claude and GPT models");
    await expect(pools).toContainText("Five-hour · 72% remaining");
    await expect(pools).toContainText("Weekly · 100% remaining");
    await expect(pools).not.toContainText(/reset unknown/);
    await local.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`quota-details-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const close = page.getByRole("button", { name: "Close usage details" });
    await close.scrollIntoViewIfNeeded();
    await expect(close).toBeInViewport({ ratio: 1 });
    if (width < 768) {
      const nav = page.getByRole("navigation", { name: "Primary (compact)" });
      const box = (await close.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual((await nav.boundingBox())!.y);
    }
    await page.screenshot({ path: info.outputPath(`quota-pools-${width}.png`) });
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await expect(summary).toBeFocused();
  });
}
