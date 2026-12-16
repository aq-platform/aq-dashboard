import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const source = readFileSync(new URL("./support/plugin-module.js", import.meta.url), "utf8");
const project = "00000000-0000-0000-0000-000000000001";
async function fixtures(page: Page, base: string, names: string[] | null = ["healthy", "peer", "future"], hold = false) {
  // Discovery is fetch-wrapped because the mock service worker handles API requests
  // before Playwright's page routes. Module imports still use real same-origin URLs.
  await page.addInitScript(({ base, names, hold }) => {
    let inner = window.fetch.bind(window);
    let release!: () => void;
    const painted = new Promise<void>(resolve => { release = resolve; });
    Object.assign(window, { releasePluginDiscovery: release, pluginDiscoveryComplete: false });
    const discoveryFetch: typeof fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.pathname !== `${base}/api/plugins`) return inner(input, init);
      if (hold) await painted;
      Object.assign(window, { pluginDiscoveryComplete: true });
      return new Response(names === null ? null : JSON.stringify({ plugins: names.map(name => ({
        name, version: "1", host_api: name === "future" ? 2 : 1, commands: [], entry: `${base}/plugin-assets/${name}/index.js`,
      })) }), { status: names === null ? 404 : 200, headers: { "Content-Type": "application/json" } });
    };
    // MSW installs its fetch interceptor after init scripts. Keep discovery in
    // front of it while letting all other requests reach the current mock network.
    Object.defineProperty(window, "fetch", {
      configurable: true,
      get: () => discoveryFetch,
      set: (value: typeof fetch) => { inner = value; },
    });
  }, { base, names, hold });
  await page.context().route("**/plugin-assets/*/index.js", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("/future/")) throw new Error("Unsupported plugin must never be imported");
    return route.fulfill({ status: path.includes("/import-failure/") ? 404 : 200, contentType: "text/javascript", body: source });
  });
}
async function clean(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
}
async function navigation(page: Page, width: number) {
  if (width < 768) {
    const nav = page.getByRole("navigation", { name: "Primary (compact)" });
    const more = nav.getByRole("button", { name: /^More(?:\s*, current section)?$/ });
    if (await more.getAttribute("aria-expanded") !== "true") await more.click();
    return nav;
  }
  return page.getByRole("navigation", { name: "Primary", exact: true });
}
for (const width of [1440, 390, 320]) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });
    test("plugin modal, project changes, native focus trap, Escape and existing Work actions", async ({ page }, info) => {
      const base = info.project.name === "plugin-base" ? "/aq" : "";
      // Hold discovery to prove the shell renders before any module loads.
      await fixtures(page, base, ["healthy", "peer", "future"], true);
      await page.goto(`${base}/work`);
      await expect(page.getByRole("heading", { name: "Work", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Open healthy" })).toHaveCount(0);
      await page.evaluate(() => (window as unknown as { releasePluginDiscovery(): void }).releasePluginDiscovery());
      const opener = page.getByRole("button", { name: "Open healthy", exact: true });
      await opener.click();
      const dialog = page.getByRole("dialog", { name: "Open healthy" });
      await expect(dialog).toContainText("Fixture project: none");
      const close = dialog.getByRole("button", { name: "Close plugin action" });
      const finish = dialog.getByRole("button", { name: "Finish fixture" });
      await close.focus(); await page.keyboard.press("Shift+Tab"); await expect(finish).toBeFocused();
      await page.keyboard.press("Tab"); await expect(close).toBeFocused();
      await clean(page);
      await page.screenshot({ path: info.outputPath(`plugin-dialog-${width}.png`) });
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
      await page.getByRole("combobox", { name: "Scope" }).selectOption(`project:${project}`);
      await expect(page).toHaveURL(url => url.searchParams.get("scope") === `project:${project}`);
      await expect(page.getByRole("combobox", { name: "Scope" })).toHaveValue(`project:${project}`);
      await opener.click(); await expect(dialog).toContainText("Fixture project: Contract fixture");
      await finish.click(); await expect(opener).toBeFocused();
      await page.getByRole("button", { name: "Create task", exact: true }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "List", exact: true })).toBeVisible();
      await expect(page.getByRole("searchbox", { name: "Search tasks" })).toBeVisible();
      await expect(page.getByText("Plugin future needs a newer AQ.", { exact: true })).toHaveCount(1);
      await page.getByRole("button", { name: "Dismiss plugin future notice" }).click();
      await expect(page.getByText("Plugin future needs a newer AQ.", { exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({ path: info.outputPath(`plugin-work-${width}.png`) });
    });

    test("plugin pages support direct entry, refresh, nested remainder, optional navigation and mobile exits", async ({ page }, info) => {
      const base = info.project.name === "plugin-base" ? "/aq" : "";
      await fixtures(page, base);
      await page.goto(`${base}/plugins/healthy/home/nested/item?scope=project:${project}`);
      await expect(page.getByText(`Fixture healthy / ${project} / nested/item`, { exact: true })).toBeVisible();
      await page.reload();
      await expect(page.getByText(`Fixture healthy / ${project} / nested/item`, { exact: true })).toBeVisible();
      const nav = await navigation(page, width);
      await expect(nav.getByRole("link", { name: "Hidden fixture page" })).toHaveCount(0);
      await nav.getByRole("link", { name: "peer fixture page" }).click();
      await expect(page.getByText(`Fixture peer / ${project} /`, { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Next fixture page" }).click();
      await expect(page).toHaveURL(new RegExp(`${base}/plugins/peer/home/next$`));
      await expect(page.getByText("Fixture peer / all / next", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await clean(page);
      await page.screenshot({ path: info.outputPath(`plugin-page-${width}.png`) });
      await (await navigation(page, width)).getByRole("link", { name: "Work", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Work", exact: true })).toBeVisible();
    });

    test("import, partial register, action and page failures stay named and localized beside a healthy peer", async ({ page }, info) => {
      const base = info.project.name === "plugin-base" ? "/aq" : "";
      await fixtures(page, base, ["import-failure", "register-failure", "action-failure", "page-failure", "healthy"]);
      await page.goto(`${base}/work`);
      for (const name of ["import-failure", "register-failure"]) {
        await expect(page.getByText(`Plugin ${name} could not be loaded.`, { exact: true })).toHaveCount(1);
      }
      await page.getByRole("button", { name: "Open action-failure", exact: true }).click();
      await expect(page.getByText("Plugin action-failure could not display its content.", { exact: true })).toHaveCount(1);
      await page.getByRole("button", { name: "Open healthy", exact: true }).click();
      await expect(page.getByRole("dialog")).toContainText("Fixture project: none");
      await page.keyboard.press("Escape");
      await (await navigation(page, width)).getByRole("link", { name: "page-failure fixture page" }).click();
      await expect(page.getByText("Plugin page-failure could not display its content.", { exact: true })).toHaveCount(1);
      await expect(page.getByText("Plugin import-failure could not be loaded.")).toHaveCount(0);
      await clean(page);
      await page.screenshot({ path: info.outputPath(`plugin-failure-${width}.png`) });
      await (await navigation(page, width)).getByRole("link", { name: "healthy fixture page" }).click();
      await expect(page.getByText("Fixture healthy / all /", { exact: true })).toBeVisible();
    });

    test("older server 404 gives clean Work and no plugin navigation", async ({ page }, info) => {
      const base = info.project.name === "plugin-base" ? "/aq" : "";
      await fixtures(page, base, null);
      await page.goto(`${base}/work`);
      await expect(page.getByRole("heading", { name: "Work", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Create task", exact: true })).toBeVisible();
      await page.waitForFunction(() => (window as unknown as { pluginDiscoveryComplete: boolean }).pluginDiscoveryComplete);
      await expect(page.getByText(/Plugin .*could not|Dashboard plugins could not/)).toHaveCount(0);
      await expect((await navigation(page, width)).getByRole("link", { name: /fixture page/ })).toHaveCount(0);
    });
  });
}
