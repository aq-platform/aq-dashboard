import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { handlersFor } from "../../mocks/handlers";
import { scopedPlaybookSettingsHandlers } from "../../mocks/scopedPlaybookSettings";
import { scoped_playbooks, PLAYBOOK_SETTINGS_PATH, SCOPED_PLAYBOOKS_PATH, readPlaybookSettings, savePlaybookSettings } from "../../api/scopedPlaybookSettings";
import { renderApp } from "../../test/renderApp";

const server = setupServer(...handlersFor("default", { fixtures: true }));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => server.use(...scopedPlaybookSettingsHandlers("p1")));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function save() {
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled());
  expect(screen.getByRole("status", { name: "Settings save status" })).toHaveTextContent("Saved.");
}
async function project() {
  const app = renderApp("/settings?tab=playbooks&scope=project:p1");
  await screen.findByLabelText("Routing playbook");
  return app;
}

describe.skipIf(!scoped_playbooks)("scoped playbook Settings", () => {
  test("Default first, every usable playbook, own scope only, persists exact assignment and delivery keys", async () => {
    // Even if a mock server returns another project's node, it is never offered.
    server.use(http.get(`${SCOPED_PLAYBOOKS_PATH}/`, () => HttpResponse.json({ items: [
      { id: "routing", scope: { kind: "server" } }, { id: "delivery", scope: { kind: "server" } },
      { id: "manual", scope: { kind: "server" } }, { id: "project-routing", scope: { kind: "project", project_id: "p1" } },
      { id: "other-project", scope: { kind: "project", project_id: "p2" } },
    ] })));
    await project();
    for (const label of ["Routing playbook", "Delivery playbook"]) {
      const options = within(screen.getByLabelText(label)).getAllByRole("option");
      expect(options[0]).toHaveTextContent(/^Default \(/);
      expect(options.map(option => option.textContent)).toEqual([label === "Routing playbook" ? "Default (routing)" : "Default (delivery)", "routing", "delivery", "Fixture manual playbook", "Fixture project routing"]);
    }
    change("Routing playbook", "project-routing"); change("Delivery playbook", "manual");
    expect(screen.getByText(/This playbook does not react to results becoming ready/)).toBeVisible();
    const versions = screen.getByRole("checkbox", { name: "Prepare versions and renumber migrations" });
    expect(versions).not.toBeChecked();
    expect(versions).toHaveAccessibleDescription(/target branch first.*on the host.*trusted repositories.*delivery playbook.*version check/);
    await userEvent.click(versions);
    await save();
    expect((await readPlaybookSettings("p1")).values).toMatchObject({
      "project.p1.playbooks.routing": "project-routing", "project.p1.playbooks.delivery": "manual", "project.p1.delivery.renumber_migrations": true,
    });
    change("Routing playbook", ""); change("Delivery playbook", ""); await save();
    expect((await readPlaybookSettings("p1")).values).toMatchObject({ "project.p1.playbooks.routing": "", "project.p1.playbooks.delivery": "" });
  });

  test("required checks round-trip names, empty list, and not set distinctly", async () => {
    const app = await project();
    expect(screen.getByLabelText("Required checks")).toHaveValue("unset");
    change("Required checks", "list"); change("Check names", "lint\nunit tests"); await save();
    expect((await readPlaybookSettings("p1")).values["project.p1.delivery.required_checks"]).toEqual(["lint", "unit tests"]);
    app.unmount(); app.router.dispose();
    const second = await project();
    expect(screen.getByLabelText("Check names")).toHaveValue("lint\nunit tests");
    change("Check names", ""); await save();
    expect((await readPlaybookSettings("p1")).values["project.p1.delivery.required_checks"]).toEqual([]);
    second.unmount(); second.router.dispose();
    const third = await project();
    expect(screen.getByLabelText("Required checks")).toHaveValue("list");
    expect(screen.getByLabelText("Check names")).toHaveValue("");
    change("Required checks", "unset"); await save();
    expect((await readPlaybookSettings("p1")).values["project.p1.delivery.required_checks"]).toBeNull();
    third.unmount(); third.router.dispose();
    await project();
    expect(screen.getByLabelText("Required checks")).toHaveValue("unset");
    expect(screen.queryByLabelText("Check names")).not.toBeInTheDocument();
  });

  test("link opens Playbooks with the project selected and warns about unsaved edits", async () => {
    const { router } = await project();
    const link = screen.getByRole("link", { name: "Add or edit playbooks" });
    expect(link).toHaveAttribute("href", "/playbooks?scope=project%3Ap1");
    change("Routing playbook", "manual");
    await userEvent.click(link);
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Leave Settings with unsaved changes?");
    await userEvent.click(screen.getByRole("button", { name: "Stay in Settings" }));
    expect(screen.getByLabelText("Routing playbook")).toHaveValue("manual");
    await save(); await userEvent.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe("/playbooks"));
    expect(new URLSearchParams(router.state.location.search).get("scope")).toBe("project:p1");
  });

  test("global defaults include only server playbooks and save the global pair and limits", async () => {
    renderApp("/settings?tab=playbooks");
    await screen.findByLabelText("Routing playbook");
    expect(screen.queryByLabelText("Required checks")).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Fixture project routing" })).not.toBeInTheDocument();
    change("Routing playbook", "manual"); change("Delivery playbook", "routing");
    change("Supervisor fix attempts", "4"); change("Maximum run depth", "5"); await save();
    expect((await readPlaybookSettings(null)).values).toMatchObject({ "global.playbooks.routing": "manual", "global.playbooks.delivery": "routing", "global.playbooks.supervisor_fix_attempts": 4, "global.playbooks.max_run_depth": 5 });
  });

  test("drafts survive section and project changes; routing editor is removed", async () => {
    const { router } = await project();
    change("Delivery playbook", "manual");
    await userEvent.click(screen.getByRole("tab", { name: "Intelligence" }));
    expect(screen.queryByRole("heading", { name: "Routing policy" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Playbooks" }));
    expect(screen.getByLabelText("Delivery playbook")).toHaveValue("manual");
    await act(() => router.navigate("/settings?tab=playbooks&scope=project:p2"));
    await screen.findAllByRole("option", { name: "Fixture other project" });
    await act(() => router.navigate("/settings?tab=playbooks&scope=project:p1"));
    expect(screen.getAllByLabelText("Delivery playbook")[0]).toHaveValue("manual");
    await save();
    expect((await readPlaybookSettings("p1")).values["project.p1.playbooks.delivery"]).toBe("manual");
  });

  test("a partial save skips a matching receipt and preserves a conflicting change", async () => {
    await project();
    change("Routing playbook", "manual");
    change("Delivery playbook", "manual");
    const initial = await readPlaybookSettings("p1");
    await savePlaybookSettings(initial, { "project.p1.playbooks.routing": "manual" });
    await save();
    const saved = await readPlaybookSettings("p1");
    expect(saved.revisions["project.p1.playbooks.routing"]).toBe("1");
    expect(saved.values["project.p1.playbooks.delivery"]).toBe("manual");
    change("Delivery playbook", "routing");
    await savePlaybookSettings(saved, { "project.p1.playbooks.delivery": "delivery" });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("changed elsewhere");
    expect(screen.getByLabelText("Delivery playbook")).toHaveValue("routing");
    expect((await readPlaybookSettings("p1")).values["project.p1.playbooks.delivery"]).toBe("delivery");
  });

  test("refused save preserves draft and leave warning", async () => {
    await project(); change("Routing playbook", "manual");
    server.use(http.put(PLAYBOOK_SETTINGS_PATH, () => HttpResponse.json({ error: "conflict" }, { status: 409 })));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your edits are preserved");
    expect(screen.getByLabelText("Routing playbook")).toHaveValue("manual");
    await userEvent.click(screen.getByRole("link", { name: "Add or edit playbooks" }));
    expect(await screen.findByRole("alertdialog")).toBeVisible();
  });
});

describe.skipIf(scoped_playbooks)("flag off", () => {
  test("Settings keeps its original sections and routing editor, without scoped reads", async () => {
    const scopedReads: string[] = [];
    server.use(http.get(PLAYBOOK_SETTINGS_PATH, () => { scopedReads.push("settings"); return HttpResponse.json({}); }));
    renderApp("/settings?tab=intelligence");
    expect(await screen.findByRole("heading", { name: "Routing policy" })).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Playbooks" })).not.toBeInTheDocument();
    expect(scopedReads).toEqual([]);
  });
});
