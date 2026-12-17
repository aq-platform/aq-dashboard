import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Detail } from "../src/api/wire/resultsFeedback";

const valid = JSON.parse(readFileSync("contracts/pinned/results-feedback/v1/fixtures/valid.json", "utf8"));
const compat = JSON.parse(readFileSync("contracts/pinned/results-feedback/v1/fixtures/compatibility.json", "utf8"));
const base = valid.find((fixture: { type: string }) => fixture.type === "Detail").value as Detail;
const envelope = (data: unknown, project?: string) => ({ ...compat.read, data,
  scope: project ? { kind: "project", project_id: project } : { kind: "all_authorized" } });

const local = "http://localhost:3102/test-accounts";
const hosted = `https://preview.example.org/review/${"long-segment".repeat(12)}?account=demo&mode=phone#results`;
const summary = `Fixture · Review Marketplace preview (${local}).\n${"Keep the checkpoint summary readable on mobile. ".repeat(7)}\nHosted preview: ${hosted}.`;
const body = `Fixture · Preview (${hosted}), or ${local}.\n<script>worker text</script> javascript:alert(1) https:///bad.example https://host:bad/path`;

// Serve the labelled fixture responses in place of the in-browser mock network.
async function serveResults(page: import("@playwright/test").Page, responses: Record<"feed" | "detail" | "comments", unknown>) {
  await page.addInitScript(responses => {
    const wrap = (inner: typeof fetch): typeof fetch => async (input, init) => {
      const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href).pathname;
      if (!path.startsWith("/api/v1/results")) return inner(input, init);
      const data = path.endsWith("/comments") ? responses.comments
        : path === "/api/v1/results" ? responses.feed : responses.detail;
      return new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
    };
    let current = wrap(window.fetch.bind(window));
    Object.defineProperty(window, "fetch", { configurable: true, get: () => current, set: (value: typeof fetch) => { current = wrap(value); } });
  }, responses);
}

test("Markdown preview links in a Results summary open a disposable preview at their exact destination", async ({ page }) => {
  // A real, throwaway preview server: the popup must reach it, not an intercepted route.
  const server = createServer((request, response) => {
    if (request.url !== "/test-accounts") { response.writeHead(404).end("Not found"); return; }
    response.writeHead(200, { "content-type": "text/html" })
      .end("<!doctype html><title>Fixture preview</title><h1>Test accounts</h1>");
  });
  await new Promise<void>(resolve => server.listen(0, resolve));
  try {
    const url = `http://localhost:${(server.address() as AddressInfo).port}/test-accounts`;
    const detail = structuredClone(base);
    // The Marketplace Checkpoint 3 shape, a descriptive label and a plain URL with adjacent punctuation.
    detail.revision.summary = `Fixture · Preview: [${url}](${url}). Labelled: [Test accounts](${url}); plain (${url}).`;
    await serveResults(page, {
      feed: envelope({ items: [detail], next_cursor: null }),
      detail: envelope(detail, detail.result.project_id),
      comments: envelope({ items: [], next_cursor: null }, detail.result.project_id),
    });
    await page.goto("/results?tab=attempts");
    const card = page.getByRole("list", { name: "Results feed" }).getByRole("article").first();
    await expect(card.getByRole("heading", { level: 2 })).toHaveText("Task Completed");
    const summaryBlock = card.locator("[id^=result-summary-]");
    await expect(summaryBlock).toBeVisible();
    expect(await summaryBlock.textContent()).toBe(`Fixture · Preview: ${url}. Labelled: Test accounts; plain (${url}).`);
    const links = summaryBlock.getByRole("link");
    await expect(links).toHaveCount(3);
    for (const link of [links.nth(0), summaryBlock.getByRole("link", { name: "Test accounts", exact: true }), links.nth(2)]) {
      await expect(link).toHaveAttribute("href", url);
      const opened = page.waitForEvent("popup");
      await link.click();
      const popup = await opened;
      await expect(popup).toHaveURL(url);
      await expect(popup.getByRole("heading", { level: 1 })).toHaveText("Test accounts");
      await popup.close();
    }
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

for (const width of [1440, 390, 320, 900]) {
  test(`complete preview URLs in feed and revision discussion at ${width}px`, async ({ page, context }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const detail = structuredClone(base);
    detail.revision.summary = summary;
    const comment = { id: "00000000-0000-4000-8000-000000000020", position: "1", revision: "1",
      thread_id: "00000000-0000-4000-8000-000000000021", thread_version: "1", thread_state: "open",
      author_id: "00000000-0000-4000-8000-000000000022", created_at_ms: 1000000,
      anchor: { kind: "result" }, history: [], body };
    const responses = {
      feed: envelope({ items: [detail], next_cursor: null }),
      detail: envelope(detail, detail.result.project_id),
      comments: envelope({ items: [comment], next_cursor: null }, detail.result.project_id),
    };
    await serveResults(page, responses);
    // The destination is intercepted: this verifies navigation without relying on a live preview.
    await context.route(/^https?:\/\/(localhost:3102|preview\.example\.org)\//, route =>
      route.fulfill({ contentType: "text/html", body: "<title>Fixture preview</title>Preview opened" }));
    await page.goto("/results?tab=attempts");
    const card = page.getByRole("list", { name: "Results feed" }).getByRole("article").first();
    const summaryBlock = card.locator("[id^=result-summary-]");
    await expect(summaryBlock).toHaveAttribute("data-clamped", "true");
    await card.getByRole("button", { name: "Show full summary" }).click();
    await expect(summaryBlock).not.toHaveAttribute("data-clamped");
    expect(await summaryBlock.textContent()).toBe(summary);
    for (const url of [local, hosted]) {
      const link = summaryBlock.getByRole("link", { name: url, exact: true });
      await expect(link).toHaveAttribute("href", url);
      await link.scrollIntoViewIfNeeded();
      await link.focus();
      await expect(link).toBeFocused();
      const opened = page.waitForEvent("popup");
      await page.keyboard.press("Enter");
      const popup = await opened;
      await expect(popup).toHaveURL(url);
      await popup.close();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await summaryBlock.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`results-preview-${width}-feed.png`) });
    await card.getByRole("button", { name: "Show less" }).click();
    await expect(summaryBlock).toHaveAttribute("data-clamped", "true");

    await page.goto(`/results/${detail.result.id}/revisions/${detail.revision.revision}`);
    await page.getByRole("button", { name: /^Comments 1/ }).click();
    const panel = page.getByRole("region", { name: "Result comments" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("link")).toHaveCount(2);
    expect(await panel.locator("article p").last().textContent()).toBe(body);
    await expect(panel.locator("script")).toHaveCount(0);
    for (const url of [hosted, local]) {
      const link = panel.getByRole("link", { name: url, exact: true });
      await expect(link).toHaveAttribute("href", url);
      const opened = page.waitForEvent("popup");
      await link.click();
      const popup = await opened;
      await expect(popup).toHaveURL(url);
      await popup.close();
    }
    await panel.getByRole("heading", { level: 2 }).scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    expect(await panel.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(false);
    await expect(panel.getByRole("button", { name: "Close comments" })).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`results-preview-${width}-discussion.png`) });
  });
}
