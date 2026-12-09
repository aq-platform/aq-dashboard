// Settings → Projects: delete a stopped project through project.delete (aq-server 7c1f0e52).
// Project bindings and the command's answers are labelled [Fixture] data injected through a fetch
// wrapper because the mock contract has no project.delete; capability presence is driven the same way.
import { expect, test, type Page } from "@playwright/test";

type Mode = "absent" | "refused" | "deleted";
function binding(n: number, enabled: boolean) {
  const id = (v: number) => `00000000-0000-4000-8000-${String(v).padStart(12, "0")}`;
  return { revision: 2, validated_at_ms: 10000, binding: {
    schema_version: 1, project_id: id(n), name: `[Fixture] Project ${n}`, enabled,
    repository_id: id(101), repository_binding_generation: 3, graph_workspace_id: id(102),
    repository_adapter_reference: "aq.git.configured", graph_adapter_reference: "aq.graph.configured",
    allowed_worker_groups: ["engineering"], allowed_node_ids: [], default_role: "developer", default_intelligence: "standard-high",
    role_notes: {}, allowed_environments: ["confined-worktree"],
  }, validation: { repository_generation: 3, repository_id: id(101), graph_workspace_id: id(102), repository_adapter_reference: "aq.git.configured",
    graph_adapter_reference: "aq.graph.configured", repository: "verified", graph: "verified", observed_at_ms: 9000, expires_at_ms: 15000 } };
}

async function inject(page: Page, mode: Mode) {
  const items = [binding(1, false), binding(2, true)];
  await page.addInitScript(({ mode, items }) => {
    let store = [...items];
    const sent: unknown[] = [];
    (window as unknown as { __deleteRequests: unknown[] }).__deleteRequests = sent;
    const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
    const wrap = (inner: typeof fetch): typeof fetch => async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname === "/api/projects") {
        return json({ items: store, next_cursor: null, execution: Object.fromEntries(store.map(i => [i.binding.project_id, true])) });
      }
      if (url.pathname === "/api/v1/commands/project.delete") {
        const body = JSON.parse(String(init?.body)) as { params: { operation_id: string; project_id: string } };
        sent.push(body);
        if (mode === "refused") return json({ request_id: "fixture", code: "conflict", message: "[Fixture] project has blockers", retryable: false,
          details: { blockers: [{ code: "live_attempts", count: 1 }, "open_operations"] } }, 409);
        store = store.filter(i => i.binding.project_id !== body.params.project_id);
        return json({ operation_id: body.params.operation_id, project_id: body.params.project_id, status: "deleted" });
      }
      const response = await inner(input, init);
      if (url.pathname !== "/api/v1/bootstrap") return response;
      const raw = await response.clone().json();
      const caps = ["projects.read", "project.delete"].filter(name => mode !== "absent" || name !== "project.delete");
      raw.data.capabilities = [...raw.data.capabilities.filter((c: { name: string }) => !caps.includes(c.name) && c.name !== "project.delete"),
        ...caps.map(name => ({ name, version: "1", enabled: true }))];
      return json(raw);
    };
    let current = wrap(window.fetch.bind(window));
    Object.defineProperty(window, "fetch", { configurable: true, get: () => current, set: (value: typeof fetch) => { current = wrap(value); } });
  }, { mode, items });
}

const card = (page: Page, n: number) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: `[Fixture] Project ${n}` }) });
async function confirm(page: Page) {
  await card(page, 1).getByRole("button", { name: "Delete project" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete [Fixture] Project 1?" });
  await expect(dialog.getByText("The GitHub repository is not deleted.")).toBeVisible();
  await dialog.getByLabel(/Type the project name/).fill("[Fixture] Project 1");
  await dialog.getByLabel("Reason").fill("Repository retired");
  return dialog;
}

test("Delete is hidden when the capability is absent and for started projects", async ({ page }) => {
  await inject(page, "absent");
  await page.goto("/settings?tab=projects");
  await expect(card(page, 1).getByRole("button", { name: "Start project" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete project" })).toHaveCount(0);
});

test("only a stopped project offers Delete, and Cancel sends nothing", async ({ page }) => {
  await inject(page, "deleted");
  await page.goto("/settings?tab=projects");
  await expect(card(page, 2).getByRole("button", { name: "Stop project" })).toBeVisible();
  await expect(card(page, 2).getByRole("button", { name: "Delete project" })).toHaveCount(0);
  const dialog = await confirm(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(card(page, 1)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __deleteRequests: unknown[] }).__deleteRequests.length)).toBe(0);
});

test("a refusal lists the server's blockers and keeps the project", async ({ page }) => {
  await inject(page, "refused");
  await page.goto("/settings?tab=projects");
  const dialog = await confirm(page);
  await dialog.getByRole("button", { name: "Delete" }).click();
  const blockers = dialog.getByRole("list", { name: "Delete blockers" });
  await expect(blockers.getByRole("listitem")).toHaveText(["live_attempts: 1", "open_operations"]);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(card(page, 1)).toBeVisible();
});

test("success removes the project from the Settings list", async ({ page }) => {
  await inject(page, "deleted");
  await page.goto("/settings?tab=projects");
  const dialog = await confirm(page);
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(dialog).toBeHidden();
  await expect(card(page, 1)).toHaveCount(0);
  await expect(card(page, 2)).toBeVisible();
  const sent = await page.evaluate(() => (window as unknown as { __deleteRequests: { params: Record<string, unknown> }[] }).__deleteRequests);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.params).toMatchObject({ project_id: "00000000-0000-4000-8000-000000000001", expected_revision: 2, reason: "Repository retired" });
  expect(sent[0]!.params.operation_id).toMatch(/^[0-9a-f-]{36}$/);
});
