import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import bootstrap from "../../contracts/proposed/bootstrap.json" with { type: "json" };
import requirements from "../../src/app/bundle-requirements.json" with { type: "json" };
import { SESSIONS } from "../../src/mocks/inspectionData";

const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const project = id(1), task = id(2), session = id(3), attempt = id(4), terminalId = id(5);
const now = () => new Date().toISOString();
const terminal = { terminal_id: terminalId, epoch: 1, session: {
  kind: "remote", session_id: session, attempt_id: attempt, node_id: id(6), boot_id: id(7), assignment_generation: 1,
} };

async function fixture(page: Page, comments = true, ownerInput?: boolean) {
  const state = { ended: false, queries: 0, watchers: [] as string[], input: [] as unknown[] };
  const started = new Date(Date.now() - 30_000).toISOString();
  const enabled = ["sessions.read", "terminal.watch", "terminal.control", "tasks.read", "human.graph.read",
    ...(comments ? ["tasks.comments.read"] : [])];
  const record = () => ({
    ...SESSIONS[0], id: session, label: "Fixture Antigravity", attempt_id: attempt,
    authority: "remote", project: { id: project, label: "Fixture project" },
    task: { type: "task", id: task, title: "Fixture task", revision: "1" },
    profile: { provider: "google", model: "gemini-4-hydrogen-medium", harness: "antigravity" },
    observation: { state: state.ended ? "ended" : "awaiting", observed_at: now(), fresh_until: new Date(Date.now() + 5000).toISOString() },
    execution_authority: state.ended ? "finished" : "granted", last_activity_at: now(), last_output_at: now(),
    lifecycle: { started_at: started, stopped_at: state.ended ? now() : null },
    terminal: { type: "terminal", id: terminalId, revision: "1" },
  });
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    const reply = (json: unknown) => route.fulfill({ json, headers: { "aq-terminal-server-time-ms": String(Date.now()) } });
    const envelope = (data: unknown) => reply({ ...bootstrap, api_version: "dashboard-read-1", data,
      server_time: now(), scope: { kind: "all_authorized" } });
    if (path === "/api/v1/bootstrap") return envelope({ ...bootstrap.data,
      contracts: [{ name: "dashboard-read", version: "dashboard-read-1", digest: `sha256:${"0".repeat(64)}` }],
      capabilities: [...requirements.required_capabilities, "tasks.comments.read"].map(name => ({
        name, version: "1", enabled: enabled.includes(name), reason: "Disabled in fixture",
      })),
    });
    if (path === "/api/settings/swarm") return reply({ revision: "1", active_mode: "normal", normal: [], reduced: [], cells: [], unclassified: [] });
    if (path === "/api/v1/sessions") return envelope({ items: [record()], next_cursor: null,
      has_more: false, snapshot_id: "fixture", total: { value: 1, accuracy: "exact" } });
    if (path === `/api/v1/sessions/${session}`) return envelope(record());
    if (path === `/api/v1/terminals/${terminalId}`) return reply({
      terminal, session_revision: 1, input_mode: "finite_v1", disconnected: false,
      terminal_policy: { input_enabled: false, max_input_bytes: 4096, max_pending_input_bytes: 32768 },
      control: { terminal, session_revision: 1, generation: 0, lease: null, fence_acknowledged: false, input_paused: false },
    });
    if (path === `/api/attempt-terminals/${attempt}/terminal/connect`) return reply({ generation: 1, owner_input: ownerInput });
    if (path === `/api/human/projects/${project}/tasks/${task}/comments`) {
      state.queries++;
      const comment = {
        task_id: task, comment_id: id(9), created_at: now(), edited_at: null, deleted_at: null, revision: "1", can_edit: false,
        author: { kind: "agent", attempt_id: attempt, session_id: session, user_id: null, display_name: null },
        body: "Final message of attempt " + attempt + ":\n\n```text\nFixture answer <b>as text</b>\n```\n",
      };
      const other = { ...comment, comment_id: id(10), author: { ...comment.author, attempt_id: id(90) },
        body: comment.body.replace("Fixture answer", "Other attempt") };
      return reply({ contract: "human-graph-1", project: { id: project, workspace_id: id(8), name: "Fixture", revision: "1" },
        observed_at: now(), data: { task_id: task, items: [other, comment], next_cursor: null } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.routeWebSocket(/\/api\/attempt-terminals\/.*\/terminal\/live/, ws => {
    state.watchers.push(ws.url());
    ws.onMessage(data => state.input.push(data));
    ws.send(JSON.stringify({ kind: "ready", server_time_ms: Date.now(), columns: 100, rows: 26 }));
    ws.send(Buffer.from("Fixture Antigravity started\r\nFixture step 1 in progress\r\n"));
  });
  return state;
}

async function capture(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(report.violations.map(v => v.id)).toEqual([]);
  if (process.env.FIXTURE_SHOTS) await page.screenshot({ path: `${process.env.FIXTURE_SHOTS}/${name}.png` });
}

for (const width of [1440, 390, 320]) {
  test(`Antigravity at ${width}px watches output, preserves it at stop and shows only its own answer`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    const state = await fixture(page);
    await page.goto(`/agents/${session}`);
    const pane = page.locator("[data-interactive-terminal]");
    await expect(pane.getByText("Connected · Output only")).toBeVisible();
    expect(new URL(state.watchers[0]!).searchParams.get("read_only")).toBe("true");
    await expect(pane).not.toHaveAttribute("data-controlling");
    await expect(pane.getByRole("button", { name: "Type", exact: true })).toHaveCount(0);
    await expect(pane).not.toContainText(/ready for typing|Grant issued|Starting|Progress unavailable/);
    await expect(pane).toContainText(/Started \d+s ago/);
    await expect(pane.locator(".xterm-rows > div").first()).toBeInViewport();
    await capture(page, `headless-${width}`);
    await pane.locator(".xterm-helper-textarea").evaluate(el => (el as HTMLElement).focus({ preventScroll: true }));
    await page.keyboard.type("must never send");
    await page.keyboard.press("Escape");
    expect(state.input).toEqual([]);
    expect(state.queries).toBe(0);
    state.ended = true;
    const button = page.getByRole("button", { name: "View answer" });
    await expect(button).toBeVisible({ timeout: 10_000 });
    await expect(pane.getByRole("figure")).toContainText("Fixture step 1 in progress");
    await button.click();
    const answer = page.getByRole("dialog", { name: "Agent answer" });
    await expect(answer).toContainText("Fixture answer <b>as text</b>");
    await expect(answer).not.toContainText("Other attempt");
    await capture(page, `answer-${width}`);
    await answer.getByRole("button", { name: "Close" }).click();
    await expect(button).toBeFocused();
    expect(state.watchers).toHaveLength(1);
  });
}

test("an ended attempt without comment permission opens no connection or comments read", async ({ page }) => {
  const state = await fixture(page, false);
  state.ended = true;
  await page.goto(`/agents/${session}`);
  await expect(page.getByText(/No live output remains/)).toBeVisible();
  await expect(page.getByRole("button", { name: "View answer" })).toHaveCount(0);
  expect(state.watchers).toEqual([]);
  expect(state.queries).toBe(0);
});

test("explicit live keyboard support overrides the older worker default", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await fixture(page, true, true);
  await page.goto(`/agents/${session}`);
  const pane = page.locator("[data-interactive-terminal]");
  await expect(pane.getByText("Connected — ready for typing")).toBeVisible();
  expect(new URL(state.watchers[0]!).searchParams.get("read_only")).toBe("false");
  await expect(pane).toHaveAttribute("data-controlling");
  await pane.getByRole("button", { name: "Type", exact: true }).click();
  await page.keyboard.press("y");
  await expect.poll(() => state.input.map(d => String(d)).join("")).toEqual("y");
});
