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
async function open() { renderApp("/settings?tab=providers"); return screen.findByRole("list", { name: "OpenAI · team credential profiles" }); }
const reloadMain = () => screen.getByRole("button", { name: "Reload main for OpenAI · team" });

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
