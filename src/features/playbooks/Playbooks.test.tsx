import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import bootstrap from "../../../contracts/proposed/bootstrap.json";
import { handlersFor } from "../../mocks/handlers";
import { PLAYBOOK_TIME, playbookPage, runDetail, runRecord } from "../../test/playbooks";
import { renderApp } from "../../test/renderApp";
const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers()); afterAll(() => server.close());
function enabled(on = true) { server.use(http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data, capabilities: [...bootstrap.data.capabilities.filter(c => c.name !== "playbooks.inspect"), { name: "playbooks.inspect", version: "1", enabled: on, reason: "Playbook runtime is not configured" }] } }))); }
function responses() { enabled(); server.use(http.get("/api/playbooks/inspection/runs", () => HttpResponse.json(playbookPage([runRecord()]))), http.get("/api/playbooks/inspection/runs/:id", ({ params }) => HttpResponse.json(runDetail(String(params.id))))); }
test("unconfigured capability makes no playbook request", async () => {
  enabled(false); let reads = 0; server.use(http.get("/api/playbooks/inspection/runs", () => { reads++; return HttpResponse.json({}); }));
  renderApp("/playbooks?view=runs"); await screen.findByText("Playbook runtime is not configured"); expect(reads).toBe(0);
});
test("discovery opens exact run and shows pins, timeline and pending operation", async () => {
  responses(); const { router } = renderApp("/playbooks?view=runs");
  const list = await screen.findByRole("list", { name: "Playbook runs" }); await userEvent.click(within(list).getByRole("link"));
  const detail = await screen.findByRole("region", { name: "Run run-0000000000000001" });
  expect(router.state.location.pathname).toBe("/playbooks/runs/run-0000000000000001");
  expect(within(detail).getByText(`sha256:${"a".repeat(64)}`)).toBeInTheDocument();
  const timeline = within(detail).getByRole("list", { name: "Execution timeline" });
  expect(within(timeline).getAllByRole("listitem").map(li => li.textContent)).toEqual(["InspectCompleted", "Request reviewWaiting"]);
  expect(within(timeline).getByText("Request review").closest("li")).toHaveAttribute("aria-current", "step");
  expect(within(detail).getByRole("tab", { name: "Execution" })).toHaveAttribute("aria-selected", "true");
  expect(within(detail).getByText("decision.request")).toBeInTheDocument(); expect(within(detail).getByText("Operation")).toBeInTheDocument();
  await userEvent.click(within(detail).getByRole("tab", { name: "Events" }));
  const table = within(detail).getByRole("table", { name: "Recent evidence" });
  expect(within(table).getAllByRole("row")).toHaveLength(3);
  expect(within(table).getByRole("link", { name: "Receipt 9007199254740993" })).toHaveAttribute("href", "#receipt-9007199254740993");
  expect(within(table).getByText(/Operation accepted · Request review/)).toBeInTheDocument();
  expect(within(detail).getByText(/^Observed \d+s ago$/)).toBeInTheDocument();
  expect(within(detail).getByRole("tab", { name: "Inputs & outputs" })).toHaveAttribute("aria-disabled", "true");
  await userEvent.click(within(detail).getByRole("tab", { name: "Definition" }));
  expect(within(detail).getByRole("link", { name: "Open in library" })).toHaveAttribute("href", `/playbooks?definition=sha256%3A${"a".repeat(64)}`);
});
test("empty and failed discovery remain distinct and failure retries explicitly", async () => {
  enabled(); let reads = 0; server.use(http.get("/api/playbooks/inspection/runs", () => ++reads === 1 ? HttpResponse.json({}, { status: 503 }) : HttpResponse.json(playbookPage([]))));
  renderApp("/playbooks?view=runs"); await screen.findByRole("alert"); expect(screen.queryByText("No runs recorded in this configured namespace.")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Try again" })); await screen.findByText("No runs recorded in this configured namespace."); expect(reads).toBe(2);
});
test("next run page uses exact cursor and keeps bounded rows", async () => {
  enabled(); const records = Array.from({ length: 25 }, (_, i) => runRecord(`run-${String(i + 1).padStart(16, "0")}`));
  server.use(http.get("/api/playbooks/inspection/runs", ({ request }) => { const q = new URL(request.url).searchParams; expect(q.get("limit")).toBe("25"); return HttpResponse.json(q.get("after") ? playbookPage([runRecord("run-0000000000000026")]) : playbookPage(records, records[24]!.id)); }));
  renderApp("/playbooks?view=runs"); await screen.findByRole("list", { name: "Playbook runs" }); await userEvent.click(screen.getByRole("button", { name: "Load more runs" }));
  await waitFor(() => expect(within(screen.getByRole("list", { name: "Playbook runs" })).getAllByRole("listitem")).toHaveLength(26));
});
test("newest-first pages send the opaque cursor back unchanged and keep the server's order", async () => {
  enabled(); const cursor = `${PLAYBOOK_TIME - 5000}:run-0000000000000002`, sent: (string | null)[] = [];
  server.use(http.get("/api/playbooks/inspection/runs", ({ request }) => {
    const after = new URL(request.url).searchParams.get("after"); sent.push(after);
    return HttpResponse.json(after ? playbookPage([runRecord("run-0000000000000001")]) : playbookPage([runRecord("run-0000000000000003"), runRecord("run-0000000000000002")], cursor));
  }));
  renderApp("/playbooks?view=runs"); await userEvent.click(await screen.findByRole("button", { name: "Load more runs" }));
  const list = screen.getByRole("list", { name: "Playbook runs" });
  await waitFor(() => expect(within(list).getAllByRole("link").map(a => a.getAttribute("href")!.slice(-1))).toEqual(["3", "2", "1"]));
  expect(sent).toEqual([null, cursor]);
});
test("admissions show pending without inventing an engine run", async () => {
  responses(); server.use(http.get("/api/playbooks/inspection/admissions", () => HttpResponse.json({ ...playbookPage([{ request_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", status: "pending", created_at_ms: 1, run_id: null, activation_revision: null, catalog_revision: null }]), revision: null })));
  renderApp("/playbooks?view=runs"); await screen.findByRole("list", { name: "Playbook runs" }); await userEvent.click(screen.getByRole("link", { name: "Start requests" }));
  await screen.findByText("No run confirmed"); expect(screen.queryByRole("link", { name: "Open run" })).toBeNull();
});
test("loaded state filter describes only loaded rows", async () => {
  responses(); renderApp("/playbooks?view=runs"); await screen.findByRole("list", { name: "Playbook runs" });
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Run state" }), "completed"); await screen.findByText("No loaded runs match these filters.");
  expect(screen.getByText("Filtering loaded runs")).toBeInTheDocument();
  expect(screen.queryByText("No runs recorded in this configured namespace.")).toBeNull();
});
test("run labels render as literal text and a forbidden read clears only its panel", async () => {
  enabled(); const badLabel = "<img src=x onerror=alert(1)>";
  server.use(http.get("/api/playbooks/inspection/runs", () => HttpResponse.json(playbookPage([{ ...runRecord(), entry: badLabel }]))));
  const { queryClient } = renderApp("/playbooks?view=runs");
  await screen.findByText(badLabel); expect(document.querySelector('img[src="x"]')).toBeNull();
  server.use(http.get("/api/playbooks/inspection/runs", () => HttpResponse.json({}, { status: 403 })));
  await queryClient.invalidateQueries({ predicate: q => q.queryKey.includes("playbook-runs") });
  await screen.findByText("Viewing playbook runs is not permitted for your account."); expect(screen.queryByText(badLabel)).toBeNull();
  expect(screen.queryByRole("heading", { name: "Access denied" })).toBeNull(); expect(screen.getByRole("navigation", { name: "Primary" })).toBeInTheDocument();
});
test("run rows show a short id, relative age and a loaded-rows time range", async () => {
  enabled(); const old = { ...runRecord("run-0000000000000002", "completed"), admitted_at_ms: PLAYBOOK_TIME - 2 * 86_400_000 };
  server.use(http.get("/api/playbooks/inspection/runs", () => HttpResponse.json(playbookPage([runRecord(), old]))));
  renderApp("/playbooks?view=runs"); const list = await screen.findByRole("list", { name: "Playbook runs" });
  const row = within(list).getByRole("link", { name: /run-0000000000000001/ });
  expect(row).toHaveTextContent(/Main\s*run-1\s*run-0000000000000001 · 5s ago/);
  expect(within(row).getByText("5s ago")).toHaveAttribute("dateTime", new Date(PLAYBOOK_TIME - 5000).toISOString());
  expect(within(list).getAllByRole("link")).toHaveLength(1);
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Time range" }), "all");
  expect(within(list).getAllByRole("link")).toHaveLength(2); expect(screen.queryByText("Filtering loaded runs")).toBeNull();
  expect(screen.getByRole("button", { name: "Refresh runs" })).toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
});

test("default filters announce nothing; a chosen state is kept in the URL and restored (ISSUE-005, ISSUE-011)", async () => {
  responses(); const { router } = renderApp("/playbooks?view=runs"); const list = await screen.findByRole("list", { name: "Playbook runs" });
  expect(screen.queryByText("Filtering loaded runs")).toBeNull();
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Run state" }), "waiting");
  expect(screen.getByText("Filtering loaded runs")).toBeInTheDocument();
  expect(new URLSearchParams(router.state.location.search).get("state")).toBe("waiting");
  // Run links carry the filters so the list comes back narrowed.
  expect(within(list).getByRole("link")).toHaveAttribute("href", "/playbooks/runs/run-0000000000000001?state=waiting");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Time range" }), "7d");
  expect(new URLSearchParams(router.state.location.search).get("range")).toBe("7d");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Run state" }), "all");
  expect(new URLSearchParams(router.state.location.search).has("state")).toBe(false);
});
test("filters from a shared URL are applied on load (ISSUE-011)", async () => {
  responses(); renderApp("/playbooks?state=completed&range=all"); await screen.findByText("No loaded runs match these filters.");
  expect(screen.getByRole("combobox", { name: "Run state" })).toHaveValue("completed"); expect(screen.getByRole("combobox", { name: "Time range" })).toHaveValue("all");
});
test("view tabs control a tabpanel (ISSUE-010)", async () => {
  responses(); renderApp("/playbooks?view=runs"); await screen.findByRole("list", { name: "Playbook runs" });
  const tab = screen.getByRole("tab", { name: "Run history" }), panel = screen.getByRole("tabpanel", { name: "Run history" });
  expect(tab).toHaveAttribute("aria-controls", panel.id); expect(within(panel).getByRole("region", { name: "Recent runs" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Library" })).not.toHaveAttribute("aria-controls");
});
test("a run deep link with both reads failing offers one retry that reloads both (ISSUE-010)", async () => {
  enabled(); let list = 0, detail = 0;
  server.use(http.get("/api/playbooks/inspection/runs", () => ++list === 1 ? HttpResponse.json({}, { status: 503 }) : HttpResponse.json(playbookPage([runRecord()]))),
    http.get("/api/playbooks/inspection/runs/:id", ({ params }) => ++detail === 1 ? HttpResponse.json({}, { status: 503 }) : HttpResponse.json(runDetail(String(params.id)))));
  renderApp("/playbooks/runs/run-0000000000000001");
  await screen.findByText(/Couldn't load this playbook run either/);
  expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByRole("region", { name: "Run run-0000000000000001" }); expect(list).toBe(2); expect(detail).toBe(2);
});
test("the run inspector names the entry as the roster does and keeps the raw id (ISSUE-012)", async () => {
  enabled(); server.use(http.get("/api/playbooks/inspection/runs", () => HttpResponse.json(playbookPage([]))),
    http.get("/api/playbooks/inspection/runs/:id", ({ params }) => { const d = runDetail(String(params.id)); return HttpResponse.json({ ...d, run: { ...d.run, entry: "build_artifact" } }); }));
  renderApp("/playbooks/runs/run-0000000000000001");
  const detail = await screen.findByRole("region", { name: "Run run-0000000000000001" });
  expect(within(detail).getByRole("heading", { level: 2, name: "Build artifact" })).toHaveAttribute("title", "build_artifact");
  expect(within(detail).getByText(/This run:/)).toHaveTextContent("This run: Build artifact");
});
test("runs are named by playbook and project; the entry shows only when it isn't main", async () => {
  const id = "247ad3c0-d889-5a0c-9f00-7c5e72b157af";
  const definition = { name: `project.${id}.587214c50081ba5dafc851085ea0bf1228a2e8ae01d008a2de5b7443f88c13d0`, version: "3", pinned_is_active: null, active: null };
  server.use(http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data, capabilities: ["playbooks.inspect", "projects.read"].map(name => ({ name, version: "1", enabled: true })) } })),
    http.get("/api/v1/projects", () => HttpResponse.json({ ...bootstrap, data: { items: [{ id, label: "aq-worker" }], next_cursor: null, has_more: false, snapshot_id: "test", total: { value: 1, accuracy: "exact" } } })),
    http.get("/api/playbooks/library/", () => HttpResponse.json({ items: [{ id: "delivery.publish", name: "delivery.publish" }] })),
    http.get("/api/playbooks/inspection/runs", () => HttpResponse.json(playbookPage([{ ...runRecord(), definition }, { ...runRecord("run-0000000000000002"), definition, entry: "retry_publish" }]))));
  renderApp("/playbooks?view=runs");
  const list = await screen.findByRole("list", { name: "Playbook runs" });
  await waitFor(() => expect(within(list).getAllByText("delivery.publish · aq-worker")).toHaveLength(2));
  const [main, retry] = within(list).getAllByRole("link");
  expect(main).not.toHaveTextContent("Main"); expect(retry).toHaveTextContent("Retry publish · ");
});
test("older runs stay reachable past the fourth page", async () => {
  enabled(); let page = 0;
  server.use(http.get("/api/playbooks/inspection/runs", () => { page++; return HttpResponse.json(playbookPage([runRecord(`run-${page}`)], page < 6 ? `cursor-${page}` : null)); }));
  renderApp("/playbooks?view=runs"); const list = await screen.findByRole("list", { name: "Playbook runs" });
  for (let count = 2; count <= 6; count++) {
    await userEvent.click(screen.getByRole("button", { name: "Load more runs" }));
    await waitFor(() => expect(within(list).getAllByRole("link")).toHaveLength(count));
  }
  expect(screen.queryByRole("button", { name: "Load more runs" })).toBeNull();
});

test.each(["roster", "detail", "admissions"])("%s capacity refusal waits for Retry-After and recovers automatically", async target => {
  responses();
  let reads = 0;
  const path = target === "roster" ? "/api/playbooks/inspection/runs" : target === "detail" ? "/api/playbooks/inspection/runs/:id" : "/api/playbooks/inspection/admissions";
  server.use(http.get(path, () => ++reads === 1
    ? HttpResponse.json({ request_id: "busy-read", code: "playbook_capacity_exhausted", message: "Busy", retryable: true }, { status: 429, headers: { "Retry-After": "10" } })
    : HttpResponse.json(target === "detail" ? runDetail("run-0000000000000001") : target === "admissions" ? { ...playbookPage([]), revision: null } : playbookPage([]))));
  // Install fake timers only when the refusal is produced; bootstrap stays on real timers.
  server.events.on("response:mocked", ({ response }) => { if (response.status === 429) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });
  try {
    renderApp(target === "detail" ? "/playbooks/runs/run-0000000000000001" : target === "admissions" ? "/playbooks?view=start-requests" : "/playbooks?view=runs");
    await vi.waitFor(() => expect(screen.getByText("Playbook capacity is busy, retrying automatically…")).toBeInTheDocument());
    expect(screen.queryByRole("alert")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(reads).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    await vi.waitFor(() => expect(screen.queryByText("Playbook capacity is busy, retrying automatically…")).toBeNull());
    expect(reads).toBe(2);
    expect(target === "detail" ? screen.getByRole("region", { name: "Run run-0000000000000001" }) : screen.getByText(target === "admissions" ? "No start requests recorded." : "No runs recorded in this configured namespace.")).toBeInTheDocument();
  } finally { server.events.removeAllListeners("response:mocked"); vi.useRealTimers(); }
});

test("capacity retries without Retry-After and a subsequent non-capacity error keeps its error state", async () => {
  responses(); let reads = 0;
  server.use(http.get("/api/playbooks/inspection/runs", () => ++reads === 1
    ? HttpResponse.json({ error: "playbook_capacity_exhausted" }, { status: 429 })
    : HttpResponse.json({}, { status: 503 })));
  server.events.on("response:mocked", ({ response }) => { if (response.status === 429) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });
  try {
    renderApp("/playbooks?view=runs");
    await vi.waitFor(() => expect(screen.getByText("Playbook capacity is busy, retrying automatically…")).toBeInTheDocument());
    await act(() => vi.advanceTimersByTimeAsync(2000));
    await vi.waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load playbook runs."));
    expect(reads).toBe(2);
    expect(screen.queryByText("Playbook capacity is busy, retrying automatically…")).toBeNull();
  } finally { server.events.removeAllListeners("response:mocked"); vi.useRealTimers(); }
});

test.each(["roster", "detail", "admissions"])("%s read_capacity refusal waits for Retry-After and shows busy, not could not be loaded", async target => {
  responses();
  let reads = 0;
  const path = target === "roster" ? "/api/playbooks/inspection/runs" : target === "detail" ? "/api/playbooks/inspection/runs/:id" : "/api/playbooks/inspection/admissions";
  server.use(http.get(path, () => ++reads === 1
    ? HttpResponse.json({ code: "playbook_capacity_exhausted", disposition: "refused", retryable: true, reason: "read_capacity", message: "Read capacity is busy." }, { status: 429, headers: { "Retry-After": "10" } })
    : HttpResponse.json(target === "detail" ? runDetail("run-0000000000000001") : target === "admissions" ? { ...playbookPage([]), revision: null } : playbookPage([]))));
  server.events.on("response:mocked", ({ response }) => { if (response.status === 429) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });
  try {
    renderApp(target === "detail" ? "/playbooks/runs/run-0000000000000001" : target === "admissions" ? "/playbooks?view=start-requests" : "/playbooks?view=runs");
    await vi.waitFor(() => expect(screen.getByText("Playbook read capacity is busy, retrying automatically…")).toBeInTheDocument());
    expect(screen.queryByText(/could not be loaded/i)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(reads).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    await vi.waitFor(() => expect(screen.queryByText("Playbook read capacity is busy, retrying automatically…")).toBeNull());
    expect(reads).toBe(2);
  } finally { server.events.removeAllListeners("response:mocked"); vi.useRealTimers(); }
});

test("driver capacity panel shows exhausted and idle /api/playbooks/status .capacity safely", async () => {
  responses();
  const reason = "<img src=x onerror=alert(1)> the driver gate, held by a manual admission";
  let mode: "exhausted" | "idle" = "exhausted";
  server.use(http.get("/api/playbooks/status", () => HttpResponse.json(mode === "exhausted"
    ? {
      server_time_ms: PLAYBOOK_TIME,
      capacity: {
        last_quantum_exhausted: true,
        exhausted_quanta: 3,
        last_exhausted_at_ms: PLAYBOOK_TIME - 60_000,
        last_exhausted_reason: reason,
      },
    }
    : {
      server_time_ms: PLAYBOOK_TIME,
      capacity: { last_quantum_exhausted: false, exhausted_quanta: 0, last_exhausted_at_ms: null, last_exhausted_reason: null },
    })));
  renderApp("/playbooks?view=runs");
  const panel = await screen.findByRole("region", { name: "Driver capacity" });
  expect(await within(panel).findByText("Exhausted")).toBeInTheDocument();
  expect(within(panel).getByText("3")).toBeInTheDocument();
  expect(within(panel).getByText("1m ago")).toHaveAttribute("dateTime", new Date(PLAYBOOK_TIME - 60_000).toISOString());
  expect(within(panel).getByText(reason)).toBeInTheDocument();
  expect(document.querySelector('img[src="x"]')).toBeNull();
  expect(document.body.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}T/);

  mode = "idle";
  await userEvent.click(within(panel).getByRole("button", { name: "Refresh driver capacity" }));
  expect(await within(panel).findByText("Available")).toBeInTheDocument();
  expect(within(panel).getByText("0")).toBeInTheDocument();
  expect(within(panel).getByText("Never")).toBeInTheDocument();
  expect(within(panel).getByText("None")).toBeInTheDocument();
});

test("driver capacity panel formats relative time without server_time_ms on /api/playbooks/status", async () => {
  responses();
  server.use(http.get("/api/playbooks/status", () => HttpResponse.json({
    capacity: {
      last_quantum_exhausted: true,
      exhausted_quanta: 1,
      last_exhausted_at_ms: PLAYBOOK_TIME - 120_000,
      last_exhausted_reason: "the driver gate, held by a manual admission",
    },
  })));
  renderApp("/playbooks?view=runs");
  const panel = await screen.findByRole("region", { name: "Driver capacity" });
  expect(await within(panel).findByText("2m ago")).toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
});

test("driver capacity panel retries 429 read_capacity after Retry-After", async () => {
  responses();
  let reads = 0;
  server.use(http.get("/api/playbooks/status", () => ++reads === 1
    ? HttpResponse.json({ code: "playbook_capacity_exhausted", disposition: "refused", retryable: true, reason: "read_capacity", message: "Busy" }, { status: 429, headers: { "Retry-After": "10" } })
    : HttpResponse.json({ server_time_ms: PLAYBOOK_TIME, capacity: { last_quantum_exhausted: false, exhausted_quanta: 0, last_exhausted_at_ms: null, last_exhausted_reason: null } })));
  server.events.on("response:mocked", ({ response }) => { if (response.status === 429) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });
  try {
    renderApp("/playbooks?view=runs");
    await vi.waitFor(() => expect(within(screen.getByRole("region", { name: "Driver capacity" })).getByText("Playbook read capacity is busy, retrying automatically…")).toBeInTheDocument());
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(reads).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    await vi.waitFor(() => expect(within(screen.getByRole("region", { name: "Driver capacity" })).getByText("Available")).toBeInTheDocument());
    expect(reads).toBe(2);
  } finally { server.events.removeAllListeners("response:mocked"); vi.useRealTimers(); }
});
