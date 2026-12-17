import { screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import bootstrap from "../../../contracts/proposed/bootstrap.json";
import { handlersFor } from "../../mocks/handlers";
import { renderApp } from "../../test/renderApp";
import { RELOAD_PATH } from "../../api/providerCredentials";
const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" })); afterEach(() => server.resetHandlers()); afterAll(() => server.close());
const profile = (id: string, needs_reload = false) => ({ id, credential: `${id}@7`, enabled: true, needs_reload, provisionable: !needs_reload, revision: 3, version: "7", ...(needs_reload && { rejection: { reason: "invalid_grant", since_ms: 100 } }) });
const v2 = (needs = false) => ({ contract: "human-provider-accounts-2", schema_version: 2, revision: 12, server_time_ms: 123, source: "startup_configuration",
  accounts: [{ provider: "openai", account_reference: "team", enabled: true, provisionable: true, credential_profiles: 2, ...(needs && { login_state: { state: "needs_reload", reason: "invalid_grant", since_ms: 100 } }), profiles: [profile("main", needs), profile("spare")] }] });
const v1 = { schema_version: 1, contract: "human-provider-accounts-1", source: "startup_configuration", server_time_ms: 123, revision: 1, accounts: [{ provider: "openai", account_reference: "team", enabled: true, provisionable: true, credential_profiles: 2 }] };
function setup(read: () => object, reply: (body: Record<string, unknown>) => Response) {
  const posts: Record<string, unknown>[] = []; let reads = 0;
  server.use(
    http.get("/api/v1/bootstrap", () => HttpResponse.json({ ...bootstrap, data: { ...bootstrap.data, capabilities: [...bootstrap.data.capabilities.filter(c => c.name !== "providers.configured.read"), { name: "providers.configured.read", version: "1", enabled: true }] } })),
    http.get("/api/settings/providers", () => HttpResponse.json({ revision: "1", available_revision: "a".repeat(64), providers: [], available: [] })),
    http.get("/api/human/provider-accounts", () => { reads++; return HttpResponse.json(read()); }),
    http.post(RELOAD_PATH, async ({ request }) => { const body = await request.json() as Record<string, unknown>; posts.push(body); return reply(body); }),
  );
  return { posts, reads: () => reads };
}
async function open() { renderApp("/settings?tab=providers"); return screen.findByRole("list", { name: "Codex · team credential profiles" }); }
const reloadMain = () => screen.getByRole("button", { name: "Reload main for Codex · team" });

test("reload per profile sends one request per click with a fresh operation id and refreshes accounts", async () => {
  let needs = true;
  const { posts, reads } = setup(() => v2(needs), () => { needs = false; return HttpResponse.json({ status: "reloaded", version: "8" }); });
  const list = await open();
  expect(within(list).getAllByRole("button", { name: /^Reload / })).toHaveLength(2);
  expect(within(list).getByText("Needs reload")).toBeVisible();
  const before = reads();
  await userEvent.click(reloadMain());
  expect(await screen.findByText("Credential reloaded (version 8).")).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toEqual({ params: { operation_id: expect.any(String), credential: "main@7", revision: 3 } });
  await waitFor(() => expect(reads()).toBeGreaterThan(before));
  await waitFor(() => expect(within(list).queryByText("Needs reload")).toBeNull());
  await userEvent.click(reloadMain());
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts[1]!.params).not.toEqual(posts[0]!.params);
});

test.each([
  ["needs_reload", HttpResponse.json({ status: "needs_reload", version: "7" }), /provider still rejects it/],
  ["source_missing", HttpResponse.json({ request_id: "r", code: "source_missing", message: "x", retryable: false }, { status: 422 }), /source file was not found/],
  ["live conflict", HttpResponse.json({ error: "conflict", message: "probe_failed: provider login probe failed" }, { status: 409 }), /provider check of the new login did not succeed/],
  ["probe_failed", HttpResponse.json({ error: "probe_failed", message: "x" }, { status: 409 }), /provider check of the new login did not succeed/],
  ["forbidden", HttpResponse.json({ error: "forbidden" }, { status: 403 }), /not allowed to reload/],
  ["server error", HttpResponse.json({}, { status: 503 }), /outcome is unknown/],
])("typed reload result %s renders as an alert", async (_name, response, text) => {
  const { posts } = setup(() => v2(true), () => response.clone());
  await open(); await userEvent.click(reloadMain());
  expect(await screen.findByRole("alert")).toHaveTextContent(text);
  expect(posts).toHaveLength(1);
  expect(reloadMain()).toBeEnabled();
});

test("older count-only contract renders the count without reload controls", async () => {
  setup(() => v1, () => HttpResponse.json({}));
  renderApp("/settings?tab=providers");
  const accounts = await screen.findByRole("list", { name: "Provider accounts" });
  expect(within(accounts).getByText("2 credential profiles")).toBeVisible();
  expect(within(accounts).queryByRole("button", { name: /^Reload / })).toBeNull();
});

test.each([
  ["google", "owner-antigravity", "Antigravity", "owner-antigravity-subscription"],
  ["ollama", "local-ollama", "OpenCode", "owner-opencode-local"],
])("names the generated %s profile without changing the reload target", async (provider, account_reference, name, label) => {
  const record = profile("aq.provider-record/00000000-0000-4000-8000-000000000001");
  const data = v2();
  Object.assign(data.accounts[0]!, { provider, account_reference, credential_profiles: 1, profiles: [record] });
  const { posts } = setup(() => data, () => HttpResponse.json({ status: "unchanged" }));
  renderApp("/settings?tab=providers");
  const accounts = await screen.findByRole("list", { name: "Provider accounts" });
  expect(within(accounts).getByText(name)).toBeVisible();
  expect(within(accounts).getByText(label)).toBeVisible();
  expect(accounts).not.toHaveTextContent("aq.provider-record/");
  expect(within(accounts).getByText("Version 7")).toBeVisible();
  await userEvent.click(within(accounts).getByRole("button", { name: `Reload ${label} for ${name}` }));
  await waitFor(() => expect(posts).toEqual([{ params: { operation_id: expect.any(String), credential: record.credential, revision: 3 } }]));
});

test("preserves named profiles and distinct reload targets on a shared account", async () => {
  const data = v2();
  const record = profile("aq.provider-record/00000000-0000-4000-8000-000000000002");
  Object.assign(data.accounts[0]!, { provider: "google", account_reference: "owner-antigravity", profiles: [record, profile("custom")] });
  setup(() => data, () => HttpResponse.json({}));
  renderApp("/settings?tab=providers");
  const accounts = await screen.findByRole("list", { name: "Antigravity credential profiles" });
  for (const id of [record.id, "custom"]) expect(within(accounts).getByRole("button", { name: `Reload ${id} for Antigravity` })).toBeEnabled();
});

test("an added provider owns one account disclosure and retains its login after removal", async () => {
  const data = v2();
  const record = profile("owner-claude-subscription");
  Object.assign(data.accounts[0]!, { provider: "anthropic", account_reference: record.id, credential_profiles: 1, profiles: [record] });
  setup(() => data, () => HttpResponse.json({}));
  let providers = ["anthropic"];
  const settings = () => ({ revision: "1", available_revision: "a".repeat(64), providers,
    available: [{ id: "anthropic", name: "Anthropic", accounts: [record.id], credential_status: "present" }] });
  server.use(http.get("/api/settings/providers", () => HttpResponse.json(settings())),
    http.post("/api/settings/providers", async ({ request }) => {
      const body = await request.json() as { providers: string[]; operation_id: string };
      providers = body.providers;
      return HttpResponse.json({ ...settings(), revision: "2", operation_id: body.operation_id });
    }));
  renderApp("/settings?tab=providers");
  const added = await screen.findByRole("list", { name: "Added providers" });
  await userEvent.click(within(added).getByText("Account details"));
  const reload = { name: "Reload owner-claude-subscription for Claude" };
  expect(await within(added).findByRole("button", reload)).toBeEnabled();
  expect(screen.getAllByTestId("provider-account")).toHaveLength(1);
  expect(within(added).getAllByText(record.id)).toHaveLength(1);
  expect(added).not.toHaveTextContent(record.credential);
  await userEvent.click(screen.getByRole("button", { name: "Remove Claude" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("Other configured accounts")).toBeVisible();
  expect(screen.getByRole("button", reload)).toBeEnabled();
  expect(screen.getAllByTestId("provider-account")).toHaveLength(1);
});
