import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const width of [320, 390, 1440]) {
  test(`usage dropdown exposes provider caps and keyboard controls at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    // Google has membership only: no usage account, cell or saved ceiling.
    await page.addInitScript(() => {
      let inner = window.fetch.bind(window);
      const outer: typeof fetch = async (input, init) => {
        const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
        if (url.pathname === "/api/settings/providers") return Response.json({
          revision: "0", available_revision: "a".repeat(64),
          providers: ["anthropic", "openai", "fixture-provider", "google"], available: [],
        });
        if (url.pathname === "/api/human/provider-accounts") return Response.json({
          schema_version: 1, contract: "human-provider-accounts-1", source: "startup_configuration",
          server_time_ms: 1, revision: 1, accounts: [],
        });
        const response = await inner(input, init);
        if (url.pathname !== "/api/v1/bootstrap") return response;
        const bootstrap = await response.json();
        if (!bootstrap.data.capabilities.some((cap: { name: string }) => cap.name === "providers.configured.read")) {
          bootstrap.data.capabilities.push({ name: "providers.configured.read", version: "1", enabled: true });
        }
        return Response.json(bootstrap);
      };
      Object.defineProperty(window, "fetch", { configurable: true, get: () => outer, set: (value: typeof fetch) => { inner = value; } });
    });
    await page.goto("/agents/swarm");
    const status = page.getByRole("region", { name: "Swarm status" });
    await expect(status).toBeVisible();
    await expect(status.getByRole("slider", { name: "Antigravity concurrent agents" })).toBeVisible();
    // Membership-only providers must not add rows above the fitted swarm tree.
    const sliderTops = await status.getByRole("slider").evaluateAll(sliders => sliders.map(slider => slider.getBoundingClientRect().top));
    expect(Math.max(...sliderTops) - Math.min(...sliderTops)).toBeLessThan(1);
    await status.getByRole("slider", { name: "Antigravity concurrent agents" }).focus();
    await expect(status.getByRole("slider", { name: "Antigravity concurrent agents" })).toBeInViewport({ ratio: 1 });
    const summary = page.getByRole("banner").locator("summary");
    await summary.focus();
    await summary.press("Enter");
    const dropdown = page.getByRole("region", { name: "Provider usage (account-wide)" });
    await expect(dropdown.getByRole("slider", { name: "Antigravity concurrent agents" })).toBeVisible();
    const name = "fixture-provider concurrent agents";
    const cap = dropdown.getByRole("slider", { name });
    await expect(cap).toHaveAttribute("aria-valuetext", "No limit");
    await cap.focus();
    await cap.press("Home");
    await expect(status.getByRole("slider", { name })).toHaveValue("0");
    await expect(dropdown).toContainText("0 concurrent · paused");
    await cap.scrollIntoViewIfNeeded();
    const violations = await new AxeBuilder({ page }).include("header")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(", ")}`)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await page.screenshot({ path: testInfo.outputPath(`provider-limits-${width}.png`) });
    await cap.press("Escape");
    await expect(dropdown).toBeHidden();
    await expect(summary).toBeFocused();
    await status.getByRole("slider", { name }).press("ArrowRight");
    await summary.press("Enter");
    await expect(cap).toHaveValue("1");
    await page.getByRole("button", { name: "Close usage details" }).click();
    await expect(summary).toBeFocused();
    const navigation = page.getByRole("navigation", { name: width < 768 ? "Primary (compact)" : "Primary", exact: true });
    await navigation.getByRole("link", { name: "Overview", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
    await summary.press("Enter");
    await expect(cap).toHaveValue("1");
  });
}
