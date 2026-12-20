import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import type { SwarmSettings, UpdateSwarmLimits } from "../../api/swarmSettings";
import { SwarmStatusHeader } from "../../features/agents/swarm/SwarmStatusHeader";
import { ProviderUsageStrip, type ProviderUsageState } from "../ProviderUsageStrip/ProviderUsageStrip";

const mock = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn() }));
vi.mock("../../app/session", () => ({ PANEL_READ: {}, useSession: () => ({ queryContext: { principalId: "test", authorizationRevision: "1" }, bootstrap: { capability: () => ({ enabled: true }) }, reportAccessDenied: vi.fn() }) }));
vi.mock("../../api/client", async importOriginal => ({ ...await importOriginal<typeof import("../../api/client")>(), apiGet: mock.get, apiSend: mock.send }));
vi.mock("../../app/useProviderUsage", () => ({ useProviderUsage: () => ({ state: usage }) }));
vi.mock("../../features/agents/swarm/ProviderBurn", () => ({ ProviderBurn: () => null }));

const usage: ProviderUsageState = { status: "ready", data: { serverTime: "2026-12-12T00:00:00Z", coverage: { state: "complete" }, providers: [
  { providerId: "codex", accountRef: "first", accountLabel: "First account", scope: "provider_account", preferredWindowId: null, windows: [] },
  { providerId: "openai", accountRef: "second", accountLabel: "Second account", scope: "provider_account", preferredWindowId: null, windows: [] },
  { providerId: "usage-only", accountRef: "third", accountLabel: "Usage only", scope: "provider_account", preferredWindowId: null, windows: [] },
] } };
let saved: SwarmSettings;
beforeEach(() => {
  vi.useFakeTimers();
  notifyManager.setScheduler(queueMicrotask);
  saved = { revision: "1", active_mode: "normal", normal: null, reduced: null, cells: [], unclassified: [], provider_limits: [{ provider: "openai", limit: null }, { provider: "limit-only", limit: 3 }] };
  mock.get.mockReset().mockImplementation(async (path: string) => {
    if (path === "/api/settings/providers") return { revision: "1", available_revision: "a".repeat(64), providers: ["openai", "google"], available: [{ id: "google", name: "Google", accounts: [], credential_status: "not_configured" }] };
    if (path === "/api/settings/swarm") return structuredClone(saved);
    if (path === "/api/human/provider-accounts") return { schema_version: 1, contract: "human-provider-accounts-1", source: "startup_configuration", server_time_ms: 1, revision: 1, accounts: [] };
    throw new Error(`Unexpected read: ${path}`);
  });
  mock.send.mockReset().mockImplementation(async (_method: string, path: string, request: UpdateSwarmLimits) => {
    expect(path).toBe("/api/settings/swarm/limits");
    if (request.expected_revision !== saved.revision) throw new ApiError("http", "conflict", { status: 409 });
    const limits = saved.provider_limits!.filter(row => row.provider !== request.provider!.provider);
    saved = { ...saved, revision: String(BigInt(saved.revision) + 1n), provider_limits: [...limits, request.provider!] };
    return structuredClone(saved);
  });
});
afterEach(() => { notifyManager.setScheduler(callback => setTimeout(callback, 0)); vi.useRealTimers(); });

async function mount(state: ProviderUsageState = usage) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await act(async () => { render(<QueryClientProvider client={client}><SwarmStatusHeader /><ProviderUsageStrip state={state} /></QueryClientProvider>); });
  return { page: within(screen.getByRole("region", { name: "Swarm status" })), dropdown: within(screen.getByRole("region", { name: "Provider usage (account-wide)" })) };
}
async function change(slider: HTMLElement, value: string) {
  await act(async () => { fireEvent.change(slider, { target: { value } }); fireEvent.keyUp(slider, { key: "ArrowLeft" }); });
}

test("both surfaces save the same Setting and immediately show each other's confirmed cap", async () => {
  const { page, dropdown } = await mount();
  const name = "Codex concurrent agents";
  expect(dropdown.getAllByRole("slider", { name })).toHaveLength(1);
  expect(dropdown.getByText(/First account/)).toBeInTheDocument();
  expect(dropdown.getByText(/Second account/)).toBeInTheDocument();
  await change(dropdown.getByRole("slider", { name }), "7");
  expect(saved.provider_limits).toContainEqual({ provider: "openai", limit: 7 });
  expect(page.getByRole("slider", { name })).toHaveValue("7");
  await change(page.getByRole("slider", { name }), "4");
  expect(saved.provider_limits).toContainEqual({ provider: "openai", limit: 4 });
  expect(dropdown.getByRole("slider", { name })).toHaveValue("4");
  expect(mock.send.mock.calls.map(call => call[2].expected_revision)).toEqual(["1", "2"]);
  await change(dropdown.getByRole("slider", { name }), "33");
  expect(saved.provider_limits).toContainEqual({ provider: "openai", limit: null });
  expect(page.getByRole("slider", { name })).toHaveAttribute("aria-valuetext", "No limit");
});

test("provider-record-only google, usage-only and limit-only providers have rows in both places", async () => {
  const { page, dropdown } = await mount();
  for (const provider of ["Antigravity", "usage-only", "limit-only"]) {
    expect(page.getByRole("slider", { name: `${provider} concurrent agents` })).toBeInTheDocument();
    expect(dropdown.getByRole("slider", { name: `${provider} concurrent agents` })).toBeInTheDocument();
  }
  expect(dropdown.getByRole("slider", { name: "Antigravity concurrent agents" })).toBeEnabled();
  await change(dropdown.getByRole("slider", { name: "Antigravity concurrent agents" }), "2");
  expect(saved.provider_limits).toContainEqual({ provider: "google", limit: 2 });
  expect(page.getByRole("slider", { name: "Antigravity concurrent agents" })).toHaveValue("2");
});

test("dropdown conflict retains its draft for review without overwriting a newer Setting", async () => {
  const { page, dropdown } = await mount();
  saved = { ...saved, revision: "2", provider_limits: [{ provider: "openai", limit: 9 }] };
  await change(dropdown.getByRole("slider", { name: "Codex concurrent agents" }), "5");
  expect(dropdown.getByRole("alert")).toHaveTextContent("Limits changed elsewhere. Reload to review your changes.");
  expect(saved.provider_limits).toEqual([{ provider: "openai", limit: 9 }]);
  expect(page.getByRole("slider", { name: "Codex concurrent agents" })).toHaveValue("9");
  await act(async () => { fireEvent.click(dropdown.getByRole("button", { name: "Reload limits" })); });
  expect(dropdown.getByRole("alert")).toHaveTextContent("Current limits reloaded. Review your slider values before retrying.");
  expect(dropdown.getByRole("slider", { name: "Codex concurrent agents" })).toHaveValue("5");
  expect(mock.send).toHaveBeenCalledTimes(1);
  expect(saved.provider_limits).toEqual([{ provider: "openai", limit: 9 }]);
  await act(async () => { fireEvent.click(dropdown.getByRole("button", { name: "Retry changes" })); });
  expect(mock.send.mock.calls[1]![2]).toMatchObject({ expected_revision: "2", provider: { provider: "openai", limit: 5 } });
  expect(page.getByRole("slider", { name: "Codex concurrent agents" })).toHaveValue("5");
});


test("caps stay available in the dropdown when quota collection is disabled", async () => {
  const { dropdown } = await mount({ status: "disabled", reason: "No quota collector" });
  expect(dropdown.getByText("Usage unavailable: No quota collector")).toBeInTheDocument();
  expect(dropdown.getByRole("slider", { name: "Antigravity concurrent agents" })).toBeEnabled();
  await change(dropdown.getByRole("slider", { name: "Antigravity concurrent agents" }), "0");
  expect(saved.provider_limits).toContainEqual({ provider: "google", limit: 0 });
  expect(dropdown.getByText("0 concurrent · paused")).toBeInTheDocument();
});

test("Antigravity's Claude-and-GPT pool has its own enabled, labeled slider when Google is added", async () => {
  saved = { ...saved, cells: [{ provider: "google-claude", intelligence_class: "deep-high", display_name: "Deep, high", normal_limit: null, reduced_limit: null, effective_limit: null, running: 0, waiting: 0 }] };
  const { page } = await mount();
  const slider = page.getByRole("slider", { name: "Antigravity Claude and GPT concurrent agents" });
  expect(slider).toBeEnabled();
  expect(page.queryByText(/Antigravity Claude and GPT · removed/)).not.toBeInTheDocument();
  await change(slider, "3");
  expect(saved.provider_limits).toContainEqual({ provider: "google-claude", limit: 3 });
});
