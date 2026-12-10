import { act, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import task from "../../../contracts/live/human-graph/examples/task.json";
import bootstrap from "../../../contracts/proposed/bootstrap.json";
import { handlersFor } from "../../mocks/handlers";
import { SWARM_MOCKUP, swarmEnvelope } from "../../mocks/swarm";
import { renderApp } from "../../test/renderApp";
const server=setupServer(...handlersFor("default"));
beforeAll(()=>server.listen({onUnhandledFrame:"error"}));afterEach(()=>server.resetHandlers());afterAll(()=>server.close());
const scope=`?scope=project:${task.project.id}`;
test("Work uses served project routes and pinned Graph fixtures",async()=>{
 const reads:string[]=[];server.events.on("request:start",({request})=>{if(new URL(request.url).pathname.includes("tasks"))reads.push(new URL(request.url).pathname);});
 renderApp(`/work${scope}&view=list`);const list=await screen.findByRole("list",{name:"Tasks"});
 expect(within(list).getByText(task.data.title)).toBeVisible();expect(reads).toContain(`/api/human/projects/${task.project.id}/tasks`);expect(reads.some(p=>p.startsWith("/api/v1/tasks"))).toBe(false);server.events.removeAllListeners();
});
test("task selection preserves scope and opens requirements and acceptance",async()=>{
 const {router}=renderApp(`/work${scope}&view=list`);const list=await screen.findByRole("list",{name:"Tasks"});await userEvent.click(within(list).getByRole("link",{name:new RegExp(task.data.title)}));
 const detail=await screen.findByRole("region",{name:task.data.title});expect(within(detail).getByRole("heading",{name:"Acceptance criteria"})).toBeVisible();expect(router.state.location.search).toContain(task.project.id);expect(within(detail).getByText(task.data.body)).toBeVisible();
});
test("project List: selecting one task then another keeps the active filter and list",async()=>{
 const search=`?${new URLSearchParams(`${scope}&view=list&state=all&q=Fixture`)}`;
 const {router}=renderApp(`/work${search}`);const list=await screen.findByRole("list",{name:"Tasks"});
 const count=within(list).getAllByRole("listitem").length;expect(count).toBeGreaterThan(1);
 await userEvent.click(within(list).getByRole("link",{name:/Fixture: Replay reconciliation/}));
 await screen.findByRole("region",{name:"Fixture: Replay reconciliation"});
 expect(router.state.location.search).toBe(search);expect(within(screen.getByRole("list",{name:"Tasks"})).getAllByRole("listitem")).toHaveLength(count);
 await userEvent.click(within(screen.getByRole("list",{name:"Tasks"})).getByRole("link",{name:/Fixture: Retire legacy lease path/}));
 await screen.findByRole("region",{name:"Fixture: Retire legacy lease path"});
 expect(router.state.location.search).toBe(search);expect(within(screen.getByRole("list",{name:"Tasks"})).getAllByRole("listitem")).toHaveLength(count);
 expect(within(screen.getByRole("group",{name:"Task state"})).getByRole("button",{name:"All history"})).toHaveAttribute("aria-pressed","true");
 expect(screen.getByRole("searchbox",{name:"Search tasks"})).toHaveValue("Fixture");
 await act(()=>router.navigate(-1));await screen.findByRole("region",{name:"Fixture: Replay reconciliation"});
 expect(router.state.location.search).toBe(search);
});
test("project List: a deep link to a task outside the filter opens it and keeps the filter",async()=>{
 const search=`?${new URLSearchParams(`${scope}&view=list&state=canceled`)}`;
 const {router}=renderApp(`/work/00000000-0000-0000-0000-000000000105${search}`);
 expect(await screen.findByRole("region",{name:"Fixture: Replay reconciliation"})).toBeVisible();
 const list=screen.getByRole("list",{name:"Tasks"});await waitFor(()=>expect(within(list).getAllByRole("listitem")).toHaveLength(1));
 expect(list).toHaveTextContent("Fixture: Retire legacy lease path");expect(router.state.location.search).toBe(search);
});
test("task state chips filter loaded tasks and live in the URL",async()=>{
 const {router}=renderApp(`/work${scope}&view=list`);await screen.findByRole("list",{name:"Tasks"});const chip=within(screen.getByRole("group",{name:"Task state"})).getByRole("button",{name:"Canceled"});await userEvent.click(chip);expect(new URLSearchParams(router.state.location.search).get("state")).toBe("canceled");expect(chip).toHaveAttribute("aria-pressed","true");const list=screen.getByRole("list",{name:"Tasks"});await waitFor(()=>expect(within(list).getAllByRole("listitem")).toHaveLength(1));expect(list).toHaveTextContent("Fixture: Retire legacy lease path");expect(screen.getByRole("heading",{name:"1 task loaded"})).toBeVisible();
});
test("project Open follows a history-only page to find later open tasks", async () => {
  const cursors: (string | null)[] = [];
  server.use(http.get(`/api/human/projects/${task.project.id}/tasks`, ({request}) => {
    const cursor = new URL(request.url).searchParams.get("cursor");
    cursors.push(cursor);
    return HttpResponse.json({...task,data:{items:[{...task.data, task_state:cursor ? "draft" : "completed",
      title:cursor ? "Visible later draft" : "Historical task"}], next_cursor:cursor ? null : "next"}});
  }));
  renderApp(`/work${scope}&view=list`);
  const list = await screen.findByRole("list",{name:"Tasks"});
  expect(within(list).getByText("Visible later draft")).toBeVisible();
  expect(within(list).queryByText("Historical task")).toBeNull();
  expect(cursors).toEqual([null,"next"]);
});
test("task search uses the project read and retains its URL",async()=>{
 const {router}=renderApp(`/work${scope}&view=list`);await screen.findByRole("list",{name:"Tasks"});await userEvent.type(screen.getByRole("searchbox",{name:"Search tasks"}),"No matching title{Enter}");await waitFor(()=>expect(router.state.location.search).toContain("q=No+matching+title"));expect(await screen.findByText("No records returned for this search.")).toBeVisible();
});
test("List asks for a project on servers without the all-project capability",async()=>{renderApp("/work?view=list");expect(await screen.findByRole("heading",{name:"Choose a project"})).toBeVisible();});
test("bare Work opens Gantt without the all-project List capability",async()=>{
 renderApp("/work");
 expect(await screen.findByRole("region",{name:"Scrollable dependency tracks"})).toBeVisible();
 expect(screen.getByRole("button",{name:"Gantt"})).toHaveAttribute("aria-pressed","true");
 expect(screen.queryByRole("heading",{name:"Choose a project"})).toBeNull();
});

function enableAllProjects(...extra: string[]) {
  const capabilities = [...bootstrap.data.capabilities, ...extra.map(name => ({ name, version: "1", enabled: true })),
    { name: "human.graph.read", version: "1", enabled: true },
    { name: "human.work.tasks.read", version: "1", enabled: true },
  ];
  server.use(http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data, capabilities } })));
}

test("All projects fetches a bounded page, loads more and uses the row's project for details", async () => {
  enableAllProjects();
  const otherProject = { id: "00000000-0000-0000-0000-000000000027", name: "Other project", workspace_id: "00000000-0000-0000-0000-000000000028" };
  const items = Array.from({ length: 50 }, (_, i) => ({
    id: `00000000-0000-0000-0000-${String(i + 1000).padStart(12, "0")}`,
    workspace_id: otherProject.workspace_id, title: `Other project task ${i + 1}`,
    task_state: "active", updated_at: "2026-11-01T12:00:00Z",
  }));
  const cursors: (string | null)[] = [];
  server.use(http.get("/api/human/work/tasks", ({ request }) => {
    const params = new URL(request.url).searchParams;
    expect(params.get("limit")).toBe("50");
    const cursor = params.get("cursor");
    cursors.push(cursor);
    return HttpResponse.json({ contract: "human-work-task-list-1", unavailable_projects: 1,
      items: cursor ? [{ ...task.data, workspace_id: task.project.workspace_id }] : items,
      projects: cursor ? [task.project] : [otherProject], next_cursor: cursor ? null : "next-page" });
  }));
  const { router } = renderApp("/work?view=list&state=all");
  const list = await screen.findByRole("list", { name: "Tasks" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(50);
  expect(cursors).toEqual([null]);
  expect(screen.getByText("Task records are unavailable for 1 project.")).toBeVisible();
  expect(within(list).getByRole("link", { name: /Other project task 1, Other project/ })).toHaveAttribute("href", expect.stringContaining(otherProject.id));
  await userEvent.click(screen.getByRole("button", { name: "Load more tasks" }));
  const link = await within(list).findByRole("link", { name: new RegExp(task.data.title) });
  expect(within(list).getAllByRole("listitem")).toHaveLength(51);
  expect(cursors).toEqual([null, "next-page"]);
  await userEvent.click(link);
  expect(await screen.findByRole("region", { name: task.data.title })).toBeVisible();
  // Selection names the row's project for the detail; the All-projects scope and the loaded list stay.
  const params = new URLSearchParams(router.state.location.search);
  expect(params.get("taskProject")).toBe(task.project.id);
  expect(params.get("scope")).toBeNull();
  expect(params.get("state")).toBe("all");
  expect(screen.getByRole("heading", { name: "51 tasks loaded" })).toBeVisible();
  expect(within(list).getByRole("link", { name: new RegExp(task.data.title) })).toHaveAttribute("aria-current", "page");
  expect(router.state.location.pathname).toBe(`/work/${task.data.id}`);
});

test("All projects: selecting one task then another keeps the active filter and list", async () => {
  enableAllProjects();
  const project = { id: "00000000-0000-0000-0000-000000000027", name: "Other project", workspace_id: "00000000-0000-0000-0000-000000000028" };
  const ids = [task.data.id, "00000000-0000-0000-0000-000000001001", "00000000-0000-0000-0000-000000001002"];
  const reads: string[] = [];
  server.use(http.get("/api/human/work/tasks", ({ request }) => {
    reads.push(new URL(request.url).search);
    return HttpResponse.json({ contract: "human-work-task-list-1", unavailable_projects: 0,
      items: ids.map((id, i) => ({ id, workspace_id: project.workspace_id, title: `Fixture browse ${i + 1}`, task_state: "draft", updated_at: "2026-11-01T12:00:00Z" })),
      projects: [project], next_cursor: null });
  }));
  const { router } = renderApp("/work?view=list&state=draft&q=Fixture");
  const list = await screen.findByRole("list", { name: "Tasks" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  const before = reads.length;
  const filters = () => { const p = new URLSearchParams(router.state.location.search); return [p.get("q"), p.get("state"), p.get("scope"), p.get("view")]; };
  await userEvent.click(within(list).getByRole("link", { name: /Fixture browse 2/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/work/${ids[1]}`));
  expect(filters()).toEqual(["Fixture", "draft", null, "list"]);
  expect(within(screen.getByRole("list", { name: "Tasks" })).getAllByRole("listitem")).toHaveLength(3);
  expect(within(list).getByRole("link", { name: /Fixture browse 2/ })).toHaveAttribute("aria-current", "page");
  await userEvent.click(within(list).getByRole("link", { name: /Fixture browse 3/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/work/${ids[2]}`));
  expect(filters()).toEqual(["Fixture", "draft", null, "list"]);
  expect(screen.getByRole("searchbox", { name: "Search tasks" })).toHaveValue("Fixture");
  expect(within(screen.getByRole("group", { name: "Task state" })).getByRole("button", { name: "Draft" })).toHaveAttribute("aria-pressed", "true");
  expect(within(screen.getByRole("list", { name: "Tasks" })).getAllByRole("listitem")).toHaveLength(3);
  expect(within(list).getByRole("link", { name: /Fixture browse 3/ })).toHaveAttribute("aria-current", "page");
  expect(within(list).getByRole("link", { name: /Fixture browse 2/ })).not.toHaveAttribute("aria-current");
  // The list is not re-read with a narrower filter on selection.
  expect(reads.slice(before).every(search => new URLSearchParams(search).get("q") === "Fixture")).toBe(true);
  // Back returns to the previous selection with the same filter.
  await act(() => router.navigate(-1));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/work/${ids[1]}`));
  expect(filters()).toEqual(["Fixture", "draft", null, "list"]);
  expect(within(screen.getByRole("list", { name: "Tasks" })).getAllByRole("listitem")).toHaveLength(3);
});

test("All projects: a deep link to a task outside the filter opens it without changing the filter", async () => {
  enableAllProjects();
  server.use(http.get("/api/human/work/tasks", () => HttpResponse.json({ contract: "human-work-task-list-1", unavailable_projects: 0,
    items: [], projects: [], next_cursor: null })));
  const search = `?view=list&state=canceled&q=Nothing&taskProject=${task.project.id}`;
  const { router } = renderApp(`/work/${task.data.id}${search}`);
  expect(await screen.findByRole("region", { name: task.data.title })).toBeVisible();
  expect(await screen.findByText("No matching tasks across projects.")).toBeVisible();
  expect(router.state.location.pathname).toBe(`/work/${task.data.id}`);
  expect(router.state.location.search).toBe(search);
});

test("Open combines independently paginated active and draft reads; All history is unfiltered", async () => {
  enableAllProjects();
  const seen: string[] = [];
  server.use(http.get("/api/human/work/tasks", ({request}) => {
    const params = new URL(request.url).searchParams, state = params.get("state") ?? "all";
    const more = params.has("cursor");
    seen.push(`${state}/${more}`);
    const size = state === "active" && !more ? 50 : 1;
    const items = Array.from({length:size}, (_, i) => ({...task.data,
      id: `00000000-0000-4000-8000-${String((state === "draft" ? 200 : more ? 100 : 1) + i).padStart(12,"0")}`,
      workspace_id:task.project.workspace_id, task_state:state === "all" ? "canceled" : state,
      title:`${state} task ${i}`, updated_at:"2026-11-01T12:00:00Z"}));
    return HttpResponse.json({contract:"human-work-task-list-1", items, projects:[task.project],
      unavailable_projects:0, next_cursor:size === 50 ? "active-next" : null});
  }));
  const {router} = renderApp("/work?view=list");
  expect(await screen.findByRole("heading",{name:"51 tasks loaded"})).toBeVisible();
  expect(screen.getByRole("button",{name:"Open"})).toHaveAttribute("aria-pressed","true");
  await userEvent.click(screen.getByRole("button",{name:"Load more tasks"}));
  expect(await screen.findByRole("heading",{name:"52 tasks loaded"})).toBeVisible();
  expect(seen).toEqual(["active/false","draft/false","active/true"]);
  await userEvent.click(screen.getByRole("button",{name:"All history"}));
  expect(await screen.findByText("all task 0")).toBeVisible();
  expect(router.state.location.search).toContain("state=all");
});

test("All projects forwards search and status together and starts a new cursor chain", async () => {
  enableAllProjects();
  const requests: URLSearchParams[] = [];
  server.use(http.get("/api/human/work/tasks", ({ request }) => {
    requests.push(new URL(request.url).searchParams);
    return HttpResponse.json({ contract: "human-work-task-list-1", items: [], projects: [], unavailable_projects: 0, next_cursor: null });
  }));
  const { router } = renderApp("/work?view=list&state=completed");
  await screen.findByText("No matching tasks across projects.");
  await userEvent.type(screen.getByRole("searchbox", { name: "Search tasks" }), "release gate{Enter}");
  await waitFor(() => expect(requests.at(-1)?.get("q")).toBe("release gate"));
  expect(requests.at(-1)?.get("state")).toBe("completed");
  expect(requests.at(-1)?.has("cursor")).toBe(false);
  expect(new URLSearchParams(router.state.location.search).get("q")).toBe("release gate");
});
test("failed and empty Graph lists remain distinct",async()=>{server.use(...handlersFor("reads-failed"));renderApp(`/work${scope}&view=list`);expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load tasks");expect(screen.queryByText("No records returned for this search.")).not.toBeInTheDocument();});
test("successful empty Graph list says no records returned",async()=>{server.use(...handlersFor("empty"));renderApp(`/work${scope}&view=list`);expect(await screen.findByText("No records returned for this search.")).toBeVisible();});
test("missing task is neutral and never echoes an arbitrary route",async()=>{renderApp(`/work/secret-task-id${scope}`);expect(await screen.findByText("This item does not exist or is not available to you.")).toBeVisible();expect(screen.queryByText("secret-task-id")).not.toBeInTheDocument();});
test("literal task titles stay text on the served route",async()=>{
 server.use(http.get(`/api/human/projects/${task.project.id}/tasks`,()=>HttpResponse.json({...task,data:{items:[{...task.data,title:'<img src=x onerror="alert(1)">'}],next_cursor:null}})));
 renderApp(`/work${scope}&view=list`);const list=await screen.findByRole("list",{name:"Tasks"});expect(within(list).getByText('<img src=x onerror="alert(1)">')).toBeVisible();expect(list.querySelector("img")).toBeNull();
});
test("task rows are one line: a status icon with an accessible name, no status label or revision (item 16)",async()=>{
 renderApp(`/work${scope}&view=list&state=all`);const list=await screen.findByRole("list",{name:"Tasks"});
 for(const item of within(list).getAllByRole("listitem")){expect(item.textContent).not.toMatch(/ · r\d|Unverified|Verified|Disputed/);const icon=within(item).getByRole("img");expect(icon).toHaveAttribute("title",icon.getAttribute("aria-label"));}
 // The list page's executions mark the replay task running; others show their lifecycle.
 const replay=within(list).getByRole("link",{name:/Fixture: Replay reconciliation/});expect(within(replay).getByRole("img",{name:"Running"})).toBeVisible();expect(replay).toHaveAttribute("title","Fixture: Replay reconciliation");
 expect(within(within(list).getByRole("link",{name:/Fixture: Define lease contract/})).getByRole("img",{name:"Complete"})).toBeVisible();
 expect(within(within(list).getByRole("link",{name:/Fixture: Implement safe recovery/})).getByRole("img",{name:"Draft"})).toBeVisible();
 expect(within(within(list).getByRole("link",{name:/Fixture: Retire legacy lease path/})).getByRole("img",{name:"Canceled"})).toBeVisible();
 expect(within(within(list).getByRole("link",{name:/Fixture: Approve recovery plan/})).getByRole("img",{name:"Active"})).toBeVisible();
 expect(within(list).queryByText(/^Active$|^Completed$/)).toBeNull();
});
test("list rows keep a short marker for retired and deleted records",async()=>{
 server.use(http.get(`/api/human/projects/${task.project.id}/tasks`,()=>HttpResponse.json({...task,data:{items:[{...task.data,retired:true}],next_cursor:null}})));
 renderApp(`/work${scope}&view=list`);const list=await screen.findByRole("list",{name:"Tasks"});expect(within(list).getByText("Retired")).toBeVisible();
});
test("legacy graph root clears on List and the selection carries into Gantt",async()=>{
 const tasks=`/work/00000000-0000-0000-0000-000000000104${scope}&view=graph&root=00000000-0000-0000-0000-000000000104`;
 const {router}=renderApp(tasks);const params=()=>new URLSearchParams(router.state.location.search);
 await userEvent.click(await screen.findByRole("button",{name:"List"}));
 await waitFor(()=>expect(params().get("view")).toBe("list"));expect(params().get("root")).toBeNull();
 const list=await screen.findByRole("list",{name:"Tasks"});const row=within(list).getByRole("link",{name:/Fixture: Replay reconciliation/});
 expect(new URL(row.getAttribute("href")!,"http://x").searchParams.get("root")).toBeNull();await userEvent.click(row);
 await screen.findByRole("region",{name:"Fixture: Replay reconciliation"});
 await userEvent.click(screen.getByRole("button",{name:"Gantt"}));
 const tracks=await screen.findByRole("region",{name:"Scrollable dependency tracks"});
 expect(within(tracks).getByRole("link",{name:/Replay reconciliation/})).toHaveAttribute("aria-current","page");
 expect(params().get("view")).toBe("gantt");expect(params().get("root")).toBeNull();
});
test("the inspector is the single task view: full copyable task ID, no Open full task link (WD-02, WD-09)",async()=>{
 renderApp(`/work/00000000-0000-0000-0000-000000000105${scope}`);const detail=await screen.findByRole("region",{name:"Fixture: Replay reconciliation"});
 expect(within(detail).queryByRole("link",{name:"Open full task"})).toBeNull();
 expect(within(detail).getByText("00000000-0000-0000-0000-000000000105",{selector:"code"})).toBeVisible();
 expect(within(detail).getByRole("button",{name:"Copy task ID"})).toBeVisible();
 // The work read names the holding attempt; the mock fixture's replay task has one.
 expect(await within(detail).findByRole("link",{name:"Open terminal"})).toHaveAttribute("href",expect.stringContaining("/agents/00000000-0000-0000-0000-000000000302"));
});

test("Work opens on the gantt by default, lists Gantt first and keeps List reachable",async()=>{
 const {router}=renderApp(`/work${scope}`);
 expect(await screen.findByRole("region",{name:"Scrollable dependency tracks"})).toBeVisible();
 expect(screen.queryByRole("list",{name:"Tasks"})).toBeNull();
 const views=within(screen.getByRole("navigation",{name:"Work view"})).getAllByRole("button");
 expect(views.map(button=>button.textContent)).toEqual(["Gantt","List"]);
 expect(views[0]).toHaveAttribute("aria-pressed","true");expect(views[1]).toHaveAttribute("aria-pressed","false");
 await userEvent.click(views[1]!);
 expect(await screen.findByRole("list",{name:"Tasks"})).toBeVisible();
 expect(new URLSearchParams(router.state.location.search).get("view")).toBe("list");
});
test("a task link that names no view opens the gantt with the task selected",async()=>{
 renderApp(`/work/00000000-0000-0000-0000-000000000105${scope}`);
 expect(await screen.findByRole("region",{name:"Scrollable dependency tracks"})).toBeVisible();
 expect(await screen.findByRole("region",{name:"Fixture: Replay reconciliation"})).toBeVisible();
});
test("All projects opens on the gantt by default, not the list",async()=>{
 enableAllProjects();
 renderApp("/work");
 expect(await screen.findByRole("heading",{name:"Dependency tracks"})).toBeVisible();
 expect(screen.queryByRole("list",{name:"Tasks"})).toBeNull();
 expect(screen.getByRole("button",{name:"Gantt"})).toHaveAttribute("aria-pressed","true");
});
test("Running chip shows only tasks an attempt executes now; Active keeps every active task", async () => {
  const { router } = renderApp(`/work${scope}&view=list&state=active`);
  let list = await screen.findByRole("list", { name: "Tasks" });
  expect(within(list).getByRole("link", { name: /Fixture: Approve recovery plan/ })).toBeVisible();
  const chips = within(screen.getByRole("group", { name: "Task state" }));
  expect(chips.getByRole("button", { name: "Active" })).toHaveAttribute("title", expect.stringMatching(/ready, queued/));
  const running = chips.getByRole("button", { name: "Running" });
  await userEvent.click(running);
  expect(new URLSearchParams(router.state.location.search).get("state")).toBe("running");
  expect(running).toHaveAttribute("aria-pressed", "true");
  list = screen.getByRole("list", { name: "Tasks" });
  await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(1));
  expect(within(within(list).getByRole("link", { name: /Fixture: Replay reconciliation/ })).getByRole("img", { name: "Running" })).toBeVisible();
  expect(within(list).queryByText("Fixture: Approve recovery plan")).toBeNull();
});

test("All projects Running lists the swarm's agents, not the active task stream", async () => {
  enableAllProjects("swarm.read");
  const reads: string[] = [];
  server.events.on("request:start", ({ request }) => { reads.push(new URL(request.url).pathname); });
  const project = { id: task.project.id, label: "Fixture project" };
  const machine = SWARM_MOCKUP.machines[0]!, node = machine.nodes[0]!, template = node.agents[0]!;
  const agent = (n: number, taskRow: { id: string; title: string } | null) => ({ ...template, project,
    session_id: `00000000-0000-4000-8000-00000000060${n}`, attempt_id: `00000000-0000-4000-8000-00000000070${n}`, task: taskRow });
  const executing = { id: task.data.id, title: "Executing task" };
  // Two agents on one task count once; a hand-started agent with no task and a queued (waiting) task are not running.
  const swarm = { ...SWARM_MOCKUP, machines: [{ ...machine, nodes: [{ ...node, agents: [agent(1, executing), agent(2, null), agent(3, executing)] }] }],
    waiting: { ...SWARM_MOCKUP.waiting, agents: [{ ...SWARM_MOCKUP.waiting.agents[0]!, task: { id: "00000000-0000-4000-8000-000000000999", title: "Queued task" } }] } };
  server.use(http.get("/api/v1/swarm", () => HttpResponse.json(swarmEnvelope(swarm))));
  renderApp("/work?view=list&state=running");
  const list = await screen.findByRole("list", { name: "Tasks" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  expect(within(list).getByRole("link", { name: "Executing task, Fixture project, Running" })).toBeVisible();
  expect(screen.queryByText("Queued task")).toBeNull();
  expect(screen.getByRole("heading", { name: "1 task running" })).toBeVisible();
  expect(reads).not.toContain("/api/human/work/tasks");
  server.events.removeAllListeners();
});

test("All projects Running says so when the server offers no swarm read", async () => {
  enableAllProjects();
  renderApp("/work?view=list&state=running");
  expect(await screen.findByText("Running tasks come from the swarm read, which this server does not offer.")).toBeVisible();
});
