import { expect, type Page, type TestInfo } from "@playwright/test";

export function lookupBase(baseURL: string) { return new URL(baseURL).pathname.replace(/\/$/, ""); }
export async function lookupNavigation(page: Page) {
  if (page.viewportSize()!.width < 768) {
    const nav = page.getByRole("navigation", { name: "Primary (compact)" });
    const more = nav.getByRole("button", { name: /^More(?:\s*, current section)?$/ });
    // A destination change closes More in an effect. Wait for that close
    // before reopening, even when consecutive plugin pages share a heading.
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    return nav;
  }
  return page.getByRole("navigation", { name: "Primary", exact: true });
}
export async function lookupCapture(page: Page, info: TestInfo, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const path = info.outputPath(`${name}-${page.viewportSize()!.width}.png`);
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: "image/png" });
}
/** Shared unchanged between the HTTP fixture and the real disposable listener. */
export async function lookupFlow(page: Page, info: TestInfo, options: {
  baseURL: string; project: string; statuses: number[]; refused?: boolean; neighbors?: boolean;
}) {
  const base = lookupBase(options.baseURL);
  const errors: string[] = [];
  const commands: { body: unknown; header: string | undefined }[] = [];
  const imported: string[] = [];
  const commandPath = `${base}/api/plugins/example/commands/ext.example.lookup`;
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith(`${base}/plugin-assets/`)) imported.push(path);
    if (path === commandPath && request.method() === "POST") commands.push({ body: request.postDataJSON(), header: request.headers()["x-aq-request"] });
  });
  const discovery = page.waitForResponse(r => new URL(r.url()).pathname === `${base}/api/plugins`);
  await page.goto(`${base}/work?scope=project:${options.project}&view=list`);
  const catalog = await discovery;
  expect(catalog.status(), "Missing example fixture: install S3 on a disposable listener").toBe(200);
  expect((await catalog.json()).plugins).toContainEqual({
    name: "example", version: "1.0.0", host_api: 1, entry: `${base}/plugin-assets/example/index.js`, commands: ["ext.example.lookup"],
  });
  const opener = page.getByRole("button", { name: "Look up reference", exact: true });
  await expect(opener).toBeVisible();
  expect(imported).toContain(`${base}/plugin-assets/example/index.js`);
  if (options.neighbors) {
    await expect(page.getByText("Plugin broken could not be loaded.", { exact: true })).toHaveCount(1);
    await expect(page.getByText("Plugin future needs a newer AQ.", { exact: true })).toHaveCount(1);
    expect(imported).not.toContain(`${base}/plugin-assets/future/index.js`);
    await page.getByRole("button", { name: "Dismiss plugin future notice" }).click();
    await expect(page.getByText("Plugin future needs a newer AQ.", { exact: true })).toHaveCount(0);
  }
  const scope = page.getByRole("combobox", { name: "Scope", exact: true });
  await expect(scope).toHaveValue(`project:${options.project}`);
  const selectedProject = scope.locator("option:checked");
  await expect(selectedProject).not.toHaveText(/^(Selected project|Unavailable project)$/);
  const projectName = (await selectedProject.textContent())!.trim();
  await opener.focus(); await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Look up reference", exact: true });
  const close = dialog.getByRole("button", { name: "Close plugin action" });
  await expect(dialog).toContainText(`Project: ${projectName}`);
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Close lookup", exact: true })).toBeFocused();
  await page.keyboard.press("Tab"); await expect(close).toBeFocused();
  await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Close lookup", exact: true }).click();
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await dialog.getByRole("textbox", { name: "Reference", exact: true }).fill("AQ-23");
  const responses: number[] = [];
  page.on("response", response => {
    if (new URL(response.url()).pathname === commandPath && response.request().method() === "POST") responses.push(response.status());
  });
  await dialog.getByRole("button", { name: "Look up", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText(options.refused ? "Lookup refused (403)"
    : options.statuses.every(status => status === 503) ? "Lookup outcome unknown after one replay" : "Fixture AQ-23");
  expect(responses).toEqual(options.statuses);
  expect(commands).toHaveLength(options.statuses.length);
  const first = commands[0] as { body: { project_id: string; idempotency_key: string; input: unknown }; header: string };
  expect(first.body).toEqual({ project_id: options.project, idempotency_key: expect.any(String), input: { reference: "AQ-23" } });
  expect(first.body.idempotency_key).toMatch(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
  for (const command of commands) { expect(command).toEqual(first); expect(command.header).toBe("1"); }
  await lookupCapture(page, info, "lookup-dialog");
  if (options.refused || options.statuses.every(status => status === 503)) {
    await expect(dialog.getByRole("button", { name: "Open lookup page" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close lookup", exact: true }).click();
    await expect(opener).toBeFocused();
  } else {
    await dialog.getByRole("button", { name: "Open lookup page", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(`${new URL(options.baseURL).origin}${base}/plugins/example/lookup/AQ-23`);
    await expect(page.getByText("Subpath: AQ-23", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("Subpath: AQ-23", { exact: true })).toBeVisible();
    await lookupCapture(page, info, "lookup-page");
    await (await lookupNavigation(page)).getByRole("link", { name: "Example lookup", exact: true }).click();
    await expect(page).toHaveURL(`${new URL(options.baseURL).origin}${base}/plugins/example/lookup`);
    await expect(page.getByRole("heading", { name: "Example lookup", exact: true })).toBeVisible();
    const work = (await lookupNavigation(page)).getByRole("link", { name: "Work", exact: true });
    await expect(work).toBeVisible();
    if (page.viewportSize()!.width < 768) await lookupCapture(page, info, "lookup-mobile-exit");
    await work.click();
  }
  await expect(page.getByRole("heading", { name: "Work", exact: true })).toBeVisible();
  expect(commands).toHaveLength(options.statuses.length);
  expect(imported).not.toContain(`${base}/plugin-assets/future/index.js`);
  expect(errors).toEqual([]);
}
