import { expect, test, type Page } from "@playwright/test";

const project = "00000000-0000-0000-0000-000000000001";

async function expectFilters(page: Page, filters: Record<string, string>) {
  await expect(page).toHaveURL(url => Object.entries(filters).every(([key, value]) => url.searchParams.get(key) === value));
}

async function allProjectWorkFixture(page: Page) {
  // The default mock bootstrap predates this capability. Supply an empty,
  // contract-shaped fixture without changing the mock scenario for other tests.
  await page.addInitScript(() => {
    const wrap = (inner: typeof fetch): typeof fetch => async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
      if (url.pathname === "/api/human/work/tasks") return Response.json({
        contract: "human-work-task-list-1", items: [], projects: [], unavailable_projects: 0, next_cursor: null,
      });
      const response = await inner(input, init);
      if (url.pathname !== "/api/v1/bootstrap" || !response.ok) return response;
      const body = await response.clone().json();
      body.data.capabilities = [
        ...body.data.capabilities.filter((cap: { name: string }) => cap.name !== "human.work.tasks.read"),
        { name: "human.work.tasks.read", version: "1", enabled: true },
      ];
      return Response.json(body);
    };
    let current = wrap(window.fetch.bind(window));
    Object.defineProperty(window, "fetch", { configurable: true, get: () => current, set: (value: typeof fetch) => { current = wrap(value); } });
  });
}

for (const scope of ["", `?scope=project:${project}`]) {
  test(`Work List search and state compose before navigation commits (${scope ? "project" : "all projects"})`, async ({ page }) => {
    if (!scope) await allProjectWorkFixture(page);
    // State chips belong to List; bare Work now opens Gantt.
    const params = new URLSearchParams(scope);
    params.set("view", "list");
    await page.goto(`/work?${params}`);
    await page.getByRole("searchbox", { name: "Search tasks" }).fill("Fixture");
    await page.evaluate(() => {
      document.querySelector('form[role="search"]')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      document.querySelector<HTMLButtonElement>('button[data-state="all"]')!.click();
    });
    const filters = { view: "list", q: "Fixture", state: "all", ...(scope ? { scope: `project:${project}` } : {}) };
    await expectFilters(page, filters);
    await page.reload();
    await expect(page.getByRole("searchbox", { name: "Search tasks" })).toHaveValue("Fixture");
    await expect(page.getByRole("button", { name: "All history", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expectFilters(page, filters);
  });
}

test("Results mode, media and time compose and survive reload", async ({ page }) => {
  await page.goto("/results?tab=attempts");
  await expect(page.getByRole("combobox", { name: "Media type" })).toBeVisible();
  await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>('#results-tab-following')!.click();
    for (const [label, value] of [["Media type", "image"], ["Time range", "7d"]]) {
      const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
      select.value = value!;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  const filters = { mode: "following", media: "image", range: "7d" };
  await expectFilters(page, filters);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Following" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("combobox", { name: "Media type" })).toHaveValue("image");
  await expect(page.getByRole("combobox", { name: "Time range" })).toHaveValue("7d");
  await expectFilters(page, filters);
});

test("Playbook run state and time compose and survive reload", async ({ page }) => {
  await page.goto(`/playbooks?view=runs&scope=project:${project}`);
  await expect(page.getByRole("combobox", { name: "Run state" })).toBeVisible();
  await page.evaluate(() => {
    for (const [name, value] of [["Run state", "completed"], ["Time range", "all"]]) {
      const label = Array.from(document.querySelectorAll("label")).find(label => label.textContent?.includes(name!))!;
      const select = label.querySelector("select")!;
      select.value = value!;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  const filters = { view: "runs", scope: `project:${project}`, state: "completed", range: "all" };
  await expectFilters(page, filters);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Run state" })).toHaveValue("completed");
  await expect(page.getByRole("combobox", { name: "Time range" })).toHaveValue("all");
  await expectFilters(page, filters);
});
