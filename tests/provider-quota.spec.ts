import { expect, test, type Locator, type Page } from "@playwright/test";
import usage from "../contracts/pinned/provider-usage/multiple-pools.json" with { type: "json" };
import type { ProviderUsageEnvelope } from "../src/api/wire/overview";

async function fourAccounts(page: Page) {
  const fixture = structuredClone(usage) as ProviderUsageEnvelope;
  const antigravity = fixture.data[2]!;
  antigravity.provider_id = "google";
  antigravity.account_label = antigravity.account_ref = "owner-antigravity";
  antigravity.antigravity_quota_pools![0]!.label = "Gemini Models";
  antigravity.antigravity_quota_pools![1]!.label = "Claude and GPT models";
  const [gemini, other] = antigravity.antigravity_quota_pools!;
  gemini!.five_hour.remaining_percent = 97.58949279785156;
  gemini!.weekly.remaining_percent = 94.6419358253479;
  other!.five_hour.remaining_percent = 100;
  other!.five_hour.resets_at = null;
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

async function checkBars(panel: Locator) {
  const bars = [
    [/OpenCode · Unlimited quota/, 0, "0% used · 100% available"],
    [/Gemini Models · Five-hour/, 2.4105072021484375, "2.41% used · 97.59% remaining"],
    [/Gemini Models · Weekly/, 5.3580641746521, "5.36% used · 94.64% remaining"],
    [/Claude and GPT models · Five-hour/, 0, "0% used · 100% remaining"],
    [/Claude and GPT models · Weekly/, 0, "0% used · 100% remaining"],
  ] as const;
  for (const [name, value, text] of bars) {
    const bar = panel.getByRole("progressbar", { name });
    await expect(bar).toBeVisible();
    await expect(bar).toHaveAttribute("aria-valuetext", text);
    await expect(bar).toHaveAttribute("data-level", "normal");
    await expect(bar).toHaveAttribute("title", name);
    expect(Number(await bar.getAttribute("aria-valuenow"))).toBeCloseTo(value, 5);
    const measured = await bar.evaluate(node => {
      const fill = node.firstElementChild!;
      return { track: node.getBoundingClientRect().width, fill: fill.getBoundingClientRect().width,
        color: getComputedStyle(fill).backgroundColor, trackColor: getComputedStyle(node).backgroundColor };
    });
    expect(measured.track).toBeGreaterThanOrEqual(24);
    expect(Math.abs(measured.fill - measured.track * value / 100)).toBeLessThan(0.1);
    expect(measured.trackColor).not.toBe(measured.color);
  }
}

for (const width of [1440, 768, 390, 320]) {
  test(`unlimited local Ollama and measured Antigravity pools at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 900 });
    await fourAccounts(page);
    await page.goto("/overview");
    const summary = page.getByRole("banner").locator("summary");
    await expect(summary.getByText("0% used", { exact: true })).toBeVisible();
    await expect(summary.getByText("Unlimited · 100% available")).toBeVisible();
    await expect(summary.getByText("Gemini Models")).toBeVisible();
    await expect(summary.getByText("Claude and GPT models")).toBeVisible();
    await expect(summary.getByText("2.41%")).toBeVisible();
    await expect(summary.getByText("5.36%")).toBeVisible();
    await expect(summary.getByText("5h used")).toBeVisible();
    await expect(summary.getByText("Week used")).toBeVisible();
    await checkBars(summary);
    await expect(summary.getByText(/^Antigravity\s+2 quota pools$/)).toBeVisible();
    await expect(summary).not.toContainText("owner-antigravity");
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
    await expect(details.getByRole("slider", { name: "OpenCode concurrent agents" })).toBeVisible();
    for (const name of ["Claude", "OpenCode", "Codex", "Antigravity"]) {
      await expect(details.getByRole("slider", { name: `${name} concurrent agents`, exact: true })).toBeVisible();
      await expect(details.getByText(name, { exact: true })).toHaveCount(1);
    }
    await expect(details).not.toContainText(/owner-antigravity|\(local\)|anthropic|openai|google/i);
    const pools = details.getByRole("list", { name: "Antigravity quota pools", exact: true });
    await expect(pools).toContainText("Gemini Models");
    await expect(pools).toContainText("Claude and GPT models");
    await checkBars(details);
    await expect(pools).toContainText("Five-hour · 2.41% used · 97.59% remaining");
    await expect(pools).toContainText("Weekly · 0% used · 100% remaining");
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
    // The product currently ships dark tokens. Check the bars on a light
    // surface too, using local overrides solely within this browser fixture.
    await page.emulateMedia({ colorScheme: "light" });
    await page.addStyleTag({ content: `:root { color-scheme: light; --color-canvas: #fff; --color-panel: #f7f8fc;
      --color-raised: #eff1f5; --color-accent: #393dbd; --color-text: #16182c;
      --color-text-secondary: #44506a; --color-border: #c6c9d5; --color-attention: #8c4a00; }` });
    await checkBars(summary);
    await summary.screenshot({ path: info.outputPath(`quota-light-${width}.png`) });
    await summary.press("Enter");
    await checkBars(details);
  });
}
