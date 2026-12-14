import { webcrypto } from "node:crypto";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { vi } from "vitest";
import bootstrap from "../../../contracts/proposed/bootstrap.json";
import { handlersFor } from "../../mocks/handlers";
import { projectRecord } from "../../test/projectBindings";
import { renderApp } from "../../test/renderApp";
import { APP, type Registration } from "./projectRegistration";

const route = "/api/repositories/projects";
const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => { sessionStorage.clear(); vi.stubGlobal("crypto", webcrypto); });
afterEach(() => { server.resetHandlers(); vi.unstubAllGlobals(); });
afterAll(() => server.close());

function fixture({ allowed = true, blank = false, ready = true } = {}) {
  const record = projectRecord();
  const items = blank ? [] : [record];
  const capabilities = ["projects.read", "projects.register"].map(name => ({ name, version:"1", enabled: name === "projects.read" || allowed }));
  const options = vi.fn(() => HttpResponse.json({
    owners: ["sample"], profiles: [APP], environments: ["container"], roles: ["developer", "reviewer"],
    levels: ["standard-medium", "standard-high"], app_creation: true, unavailable: ready ? null : "Connect Graph first.",
  }));
  server.use(
    http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data, capabilities: [
      ...bootstrap.data.capabilities.filter(c => !capabilities.some(a => a.name === c.name)), ...capabilities,
    ] } })),
    http.get(route, options),
    http.get("/api/projects", () => HttpResponse.json({ items, next_cursor: null, execution: { [record.binding.project_id]: true } })),
  );
  renderApp("/settings?tab=projects");
  return { record, items, options };
}
async function openAdd() {
  await userEvent.click(await screen.findByRole("button", { name: "Add project" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Add project" }));
  await dialog.findByLabelText("Repository name");
  return dialog;
}

test("servers without project registration never request owner options", async () => {
  const f = fixture({ allowed: false });
  await screen.findByRole("heading", { name: "Project 1" });
  expect(screen.queryByRole("button", { name: /Add project|Configure/ })).toBeNull();
  expect(f.options).not.toHaveBeenCalled();
});
test("a missing service explains why registration is disabled", async () => {
  fixture({ready:false});
  const dialog = await openAdd();
  await userEvent.type(dialog.getByLabelText("Repository name"), "widgets");
  expect(dialog.getByText("Connect Graph first.")).toBeVisible();
  expect(dialog.getByRole("button",{name:"Connect repository"})).toBeDisabled();
});
test("connect from an empty installation, with validation and the server's choices", async () => {
  const f = fixture({ blank:true });
  const sent: Registration[] = [];
  server.use(http.post(route, async ({request}) => {
    const change = await request.json() as Registration;
    sent.push(change);
    f.record.binding.name = change.name;
    f.items.push(f.record);
    return HttpResponse.json({ operation_id:change.operation_id, project_id:f.record.binding.project_id, disposition:"bound", execution:true });
  }));
  const dialog = await openAdd();
  const input = dialog.getByLabelText("Repository name");
  await userEvent.type(input,"owner/repo");
  const submit=dialog.getByRole("button",{name:"Connect repository"});
  expect(submit).toBeDisabled();
  await userEvent.clear(input);
  await userEvent.type(input,"widgets");
  await userEvent.dblClick(submit);
  await screen.findByRole("heading",{name:"widgets"});
  expect(sent).toEqual([{operation_id:expect.any(String), mode:"existing", github:{owner:"sample",name:"widgets"}, name:"widgets", environment:"container",
    default_role:"developer", default_intelligence:"standard-high", credential_profile:APP}]);
});
test("incomplete registration resumes with the same request and operation after closing", async () => {
  const f = fixture({ blank:true });
  const sent: Registration[] = [];
  server.use(http.post(route, async ({request}) => {
    const change = await request.json() as Registration;
    sent.push(change);
    const receipt = {operation_id:change.operation_id, project_id:f.record.binding.project_id};
    if (sent.length === 1) return HttpResponse.json({...receipt, disposition:"incomplete", error:{message:"Graph unavailable"}});
    if (sent.length === 2) return HttpResponse.error();
    f.record.binding.name=change.name;
    f.items.push(f.record);
    return HttpResponse.json({...receipt,disposition:"bound",execution:true});
  }));
  const dialog = await openAdd();
  await userEvent.selectOptions(dialog.getByLabelText("Repository source"),"create");
  await userEvent.type(dialog.getByLabelText("Repository name"),"widgets");
  await userEvent.click(dialog.getByRole("button",{name:"Create repository and project"}));
  await dialog.findByText("Graph unavailable");
  await userEvent.click(dialog.getByRole("button",{name:"Close"}));
  await userEvent.click(screen.getByRole("button",{name:"Resume adding project"}));
  await userEvent.click(dialog.getByRole("button",{name:"Retry same operation"}));
  await dialog.findByText(/AQ did not confirm/);
  await userEvent.click(dialog.getByRole("button",{name:"Retry same operation"}));
  await screen.findByRole("heading",{name:"widgets"});
  expect(sent[0]?.mode).toBe("create");
  expect(sent).toEqual([sent[0],sent[0],sent[0]]);
});
test("configuration updates defaults without changing the repository or admission rules", async () => {
  const f=fixture();
  const prior={...f.record.binding};
  const changes:unknown[]=[];
  server.use(http.post(`/api/projects/${prior.project_id}`, async ({request}) => {
    const change = await request.json() as { operation_id:string; binding:typeof prior };
    changes.push(change);
    f.record.binding=change.binding;
    f.record.revision++;
    return HttpResponse.json({operation_id:change.operation_id,record:f.record});
  }));
  await userEvent.click(await screen.findByRole("button",{name:"Configure"}));
  const dialog=within(screen.getByRole("dialog"));
  const name=await dialog.findByLabelText("Project name");
  await userEvent.clear(name);
  await userEvent.type(name,"Widgets");
  await userEvent.selectOptions(dialog.getByLabelText("Default role"),"reviewer");
  await userEvent.selectOptions(dialog.getByLabelText("Default level"),"standard-medium");
  await userEvent.click(dialog.getByRole("button",{name:"Save changes"}));
  await screen.findByRole("heading",{name:"Widgets"});
  expect(changes).toEqual([{ operation_id:expect.any(String), expected_revision:2, binding:{...prior,name:"Widgets",default_role:"reviewer",default_intelligence:"standard-medium"} }]);
});

test("a rename accepts the server's omitted developer and standard-high defaults", async () => {
  const f = fixture();
  server.use(http.post(`/api/projects/${f.record.binding.project_id}`, async ({request}) => {
    const change = await request.json() as { operation_id:string; binding:typeof f.record.binding };
    f.record.binding = { ...change.binding, default_role:undefined, default_intelligence:undefined };
    f.record.revision++;
    return HttpResponse.json({operation_id:change.operation_id, record:f.record});
  }));
  await userEvent.click(await screen.findByRole("button",{name:"Configure"}));
  const dialog = within(screen.getByRole("dialog"));
  await userEvent.type(await dialog.findByLabelText("Project name")," renamed");
  await userEvent.click(dialog.getByRole("button",{name:"Save changes"}));
  await screen.findByRole("heading",{name:"Project 1 renamed"});
  expect(screen.queryByRole("dialog")).toBeNull();
});
