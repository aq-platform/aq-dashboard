import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { vi } from "vitest";
import { ACTIVITY_POLL_MS, SupervisorActivityIndicator } from "./SupervisorActivity";

vi.mock("../../app/session", () => ({ useSession: () => ({ queryContext: { principalId: "p", authorizationRevision: "1", contractVersion: "dashboard-read-1" } }) }));
const CHAT = "00000000-0000-4000-8000-000000000001", PROJECT_CHAT = "00000000-0000-4000-8000-000000000099";
const PROJECT = "a22afccc-d61a-5f77-aef8-9fd73311c68a";
const NOW = 1_800_000_000_000;
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => { server.resetHandlers(); vi.useRealTimers(); });
afterAll(() => server.close());

function wire(overrides: Record<string, unknown> = {}) {
  return {
    api_version: "supervisor-activity-1", scope: { kind: "global_supervisor", conversation_id: CHAT }, server_time_ms: NOW,
    session_instance_id: "68e46bb3-0000-4000-8000-000000000001", phase: "running", activity: "working", tool_name: null,
    observed_at_ms: NOW - 12_000, fresh_until_ms: NOW + 20_000, freshness: "fresh", source: "native_event",
    recent_actions: [{ command_name: "message.send", at_ms: NOW - 120_000, outcome: "ok" }, { command_name: "task.list", at_ms: NOW - 12_000, outcome: "error" }],
    ...overrides,
  };
}
function serve(body: () => Response | Record<string, unknown>, path = CHAT) {
  const reads: string[] = [];
  server.use(http.get(`/api/supervisors/${path}/activity`, ({ request }) => { reads.push(new URL(request.url).pathname); const value = body(); return value instanceof Response ? value : HttpResponse.json(value); }));
  return reads;
}
function mount(props: Partial<{ conversationId: string; projectId: string | null; visible: boolean }> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const element = (p: typeof props) => <QueryClientProvider client={client}><SupervisorActivityIndicator conversationId={CHAT} projectId={null} visible {...p} /></QueryClientProvider>;
  const view = render(element(props));
  return { ...view, update: (next: typeof props) => view.rerender(element({ ...props, ...next })) };
}
const line = () => screen.getByLabelText("Supervisor activity").querySelector("[data-activity-state]") as HTMLElement;

test.each([
  ["reading", "Reading"], ["thinking", "Thinking"], ["running_tool", "Running tool shell"], ["working", "Working"], ["idle", "Idle"],
])("renders a fresh observed %s as a confident live state with phase and relative time", async (activity, label) => {
  serve(() => wire({ activity, tool_name: "shell" }));
  mount();
  expect(await screen.findByText(label)).toBeInTheDocument();
  expect(line()).toHaveAttribute("data-activity-state", "fresh");
  expect(line()).toHaveAttribute("data-confident");
  expect(line()).toHaveTextContent("phase running");
  expect(line()).toHaveTextContent("observed 12s ago");
  if (activity !== "running_tool") expect(line()).not.toHaveTextContent("shell");
});

test("unknown and inferred activity are not confident; disconnected is distinct", async () => {
  let body = wire({ activity: "unknown" });
  serve(() => body);
  const app = mount();
  expect(await screen.findByText("Activity unknown")).toBeInTheDocument();
  expect(line()).not.toHaveAttribute("data-confident");
  app.unmount();
  body = wire({ source: "inferred" });
  const second = mount();
  expect(await screen.findByText("Probably working (inferred)")).toBeInTheDocument();
  expect(line()).toHaveAttribute("data-activity-state", "fresh");
  expect(line()).not.toHaveAttribute("data-confident");
  second.unmount();
  body = wire({ activity: "disconnected", freshness: "disconnected" });
  mount();
  expect(await screen.findByText("Disconnected")).toBeInTheDocument();
  expect(line()).toHaveAttribute("data-activity-state", "disconnected");
});

test("a server-stale observation renders stale", async () => {
  serve(() => wire({ freshness: "stale" }));
  mount();
  expect(await screen.findByText("Last seen: Working")).toBeInTheDocument();
  expect(line()).toHaveAttribute("data-activity-state", "stale");
  expect(line()).toHaveTextContent("· stale");
});

test("turns stale when fresh_until passes without a newer read, and polls on the bounded interval", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"] });
  const reads = serve(() => reads.length > 1 ? HttpResponse.error() : wire({ fresh_until_ms: NOW + 3000 }));
  mount();
  await vi.waitFor(() => expect(screen.getByText("Working")).toBeInTheDocument());
  expect(line()).toHaveAttribute("data-activity-state", "fresh");
  await act(() => vi.advanceTimersByTimeAsync(3500));
  expect(line()).toHaveAttribute("data-activity-state", "stale");
  await act(() => vi.advanceTimersByTimeAsync(ACTIVITY_POLL_MS));
  expect(reads.length).toBeGreaterThanOrEqual(2);
});

test("a null session shows the no-session state", async () => {
  serve(() => wire({ session_instance_id: null, phase: null, activity: "unknown", recent_actions: [] }));
  mount();
  expect(await screen.findByText("No supervisor session")).toBeInTheDocument();
  expect(line()).toHaveAttribute("data-activity-state", "no_session");
  expect(screen.getByText("No recent actions.")).toBeInTheDocument();
});

test("recent actions are listed newest first with outcome and age", async () => {
  serve(() => wire());
  mount();
  const list = await screen.findByRole("list", { name: "Recent supervisor actions" });
  expect(within(list).getAllByRole("listitem").map(item => item.textContent)).toEqual(["task.list · error · 12s ago", "message.send · ok · 2m ago"]);
});

test("loading, then a failure with a retry; an unauthorized read stops polling", async () => {
  let fail = true;
  serve(() => fail ? new HttpResponse(null, { status: 503 }) : wire());
  mount();
  expect(screen.getByText("Loading supervisor activity…")).toBeInTheDocument();
  expect(await screen.findByText(/Supervisor activity could not be read/)).toBeInTheDocument();
  fail = false;
  screen.getByRole("button", { name: "Retry activity" }).click();
  expect(await screen.findByText("Working")).toBeInTheDocument();
});

test("an unauthorized read shows the unavailable state without a retry loop", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  const reads = serve(() => HttpResponse.json({ error: "forbidden", message: "Forbidden" }, { status: 403 }));
  mount();
  await vi.waitFor(() => expect(screen.getByText("Supervisor activity is not available to you.")).toBeInTheDocument());
  await act(() => vi.advanceTimersByTimeAsync(ACTIVITY_POLL_MS * 3));
  expect(reads).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Retry activity" })).toBeNull();
});

test("a project chat reads only its own conversation and refuses another project's supervisor", async () => {
  const reads = serve(() => wire({ scope: { kind: "project_supervisor", conversation_id: PROJECT_CHAT, project_id: "c8fb7af5-0000-4000-8000-000000000001" } }), PROJECT_CHAT);
  mount({ conversationId: PROJECT_CHAT, projectId: PROJECT });
  expect(await screen.findByText("Supervisor activity could not be read.")).toBeInTheDocument();
  expect(screen.queryByText("Working")).toBeNull();
  expect(reads).toEqual([`/api/supervisors/${PROJECT_CHAT}/activity`]);
});

test("does not read while hidden and stops polling when hidden or unmounted", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  const reads = serve(() => wire());
  const app = mount({ visible: false });
  await act(() => vi.advanceTimersByTimeAsync(ACTIVITY_POLL_MS * 2));
  expect(reads).toHaveLength(0);
  app.update({ visible: true });
  await vi.waitFor(() => expect(reads).toHaveLength(1));
  await act(() => vi.advanceTimersByTimeAsync(ACTIVITY_POLL_MS));
  await vi.waitFor(() => expect(reads).toHaveLength(2));
  app.update({ visible: false });
  await act(() => vi.advanceTimersByTimeAsync(ACTIVITY_POLL_MS * 3));
  expect(reads).toHaveLength(2);
  app.update({ visible: true });
  await vi.waitFor(() => expect(reads.length).toBeGreaterThanOrEqual(3));
  const before = reads.length;
  app.unmount();
  await act(() => vi.advanceTimersByTimeAsync(ACTIVITY_POLL_MS * 3));
  expect(reads).toHaveLength(before);
});
