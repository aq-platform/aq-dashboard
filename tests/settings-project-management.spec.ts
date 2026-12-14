import { expect, test, type Page } from "@playwright/test";
import { projectRecord } from "../src/test/projectBindings";

async function install(page: Page) {
  const record = projectRecord();
  record.binding.name = "[Fixture] Calendar";
  await page.addInitScript(({record}) => {
    let items: typeof record[] = [];
    const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
    const wrap = (inner: typeof fetch): typeof fetch => async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path === "/api/projects") return json({ items, next_cursor: null, execution: { [record.binding.project_id]: true } });
      const request = init?.body ? JSON.parse(String(init.body)) : null;
      if (path === "/api/repositories/projects") {
        if (!request) return json({ owners: ["fixture-org"], profiles:["aq-github-app"], environments:["confined-worktree"],
          roles:["developer","reviewer"], levels:["standard-medium","standard-high"], app_creation:true, unavailable:null });
        record.binding.name = request.name;
        items = [record];
        return json({ operation_id:request.operation_id, project_id:record.binding.project_id, disposition:"bound", execution:true });
      }
      if (path === "/api/v1/commands/project.delete") {
        items = [];
        return json({ project_id:record.binding.project_id, operation_id:request.params.operation_id, disposition:"deleted" });
      }
      if (path === `/api/projects/${record.binding.project_id}` || path === `/api/projects/${record.binding.project_id}/disable`) {
        if (!request) return json(record);
        record.revision++;
        if (request.binding) record.binding = request.binding;
        else record.binding.enabled = false;
        return json({ record, operation_id:request.operation_id });
      }
      const response = await inner(input,init);
      if (path !== "/api/v1/bootstrap") return response;
      const raw = await response.clone().json();
      const names = ["projects.register","projects.read","project.delete"];
      raw.data.capabilities = [...raw.data.capabilities.filter((x:{name:string}) => !names.includes(x.name)),
        ...names.map(name => ({name,version:"1",enabled:true}))];
      return json(raw);
    };
    let current = wrap(window.fetch.bind(window));
    Object.defineProperty(window,"fetch",{ configurable:true, get:()=>current, set:(value:typeof fetch)=> { current=wrap(value); } });
  }, {record});
}

for (const width of [1440,390,320]) {
  test(`[Fixture] Add, configure, stop and remove a project at ${width}px`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({width,height:width===1440?950:850});
    await install(page);
    await page.goto("/settings?tab=projects");
    const button = (name:string) => page.getByRole("button",{name,exact:true});
    await button("Add project").click();
    const dialog=page.getByRole("dialog");
    await dialog.getByLabel("Repository source").selectOption("create");
    await dialog.getByLabel("Repository name").fill("calendar");
    await dialog.getByLabel("Project name").fill("[Fixture] Calendar");
    await expect(dialog.getByText(/AQ adds a README/)).toBeVisible();
    await expect(dialog.getByRole("button",{name:"Cancel"})).toBeVisible();
    expect(await dialog.evaluate(el => el.scrollWidth-el.clientWidth)).toBe(0);
    await button("Create repository and project").click();
    await expect(page.getByRole("heading",{name:"[Fixture] Calendar"})).toBeVisible();
    await button("Configure").click();
    await dialog.getByLabel("Project name").fill("[Fixture] Updated calendar");
    await dialog.getByLabel("Default role").selectOption("reviewer");
    await button("Save changes").click();
    await expect(page.getByRole("heading",{name:"[Fixture] Updated calendar"})).toBeVisible();
    await button("Stop project").click();
    await button("Delete project").click();
    await expect(dialog.getByText(/GitHub repository is not deleted/)).toBeVisible();
    await expect(button("Delete")).toBeDisabled();
    await dialog.getByLabel(/Type the project name/).fill("[Fixture] Updated calendar");
    await dialog.getByLabel("Reason").fill("End of test");
    await button("Delete").click();
    await expect(page.getByText("No project execution bindings configured.")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth-innerWidth)).toBe(0);
  });
}
