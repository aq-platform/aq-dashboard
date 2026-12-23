import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * aq-server #99 re-pin (human-graph-1 `held` readiness, hold reasons and history changes; results-feedback-1.1
 * `process_outcome`) at 1440x900 and 390x844. The server's own examples, contracts/live/human-graph/examples/
 * work.json and history.json, describe the base fixture task 0x003 (same project and task IDs), so they are served
 * verbatim for it. Unknown future enum values must read as a neutral "Unknown (value)" (lesson W77).
 */
const project = "00000000-0000-0000-0000-000000000001", scope = `scope=project:${project}`;
const id = (n: number) => `00000000-0000-0000-0000-${n.toString(16).padStart(12, "0")}`;
const base = id(3), approve = id(0x104), replay = id(0x105);
const workExample = JSON.parse(readFileSync("contracts/live/human-graph/examples/work.json", "utf8"));
const historyExample = JSON.parse(readFileSync("contracts/live/human-graph/examples/history.json", "utf8"));
const holdMessage: string = workExample.data.readiness.reasons[0].message;
const evidence = process.env.EVIDENCE_DIR;
const inspector = (page: Page) => page.locator("[data-task-inspector]");
const section = (page: Page, name: string) => inspector(page).locator("section[data-section]").filter({ has: page.getByRole("button", { name, exact: true }) });
const statusFact = (page: Page, label: string) => page.getByRole("dialog", { name: "Task status" })
  .locator("dt").filter({ hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");
async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}
async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
}

async function chipContrast(chip: Locator) {
  const contrast = await chip.evaluate(element => {
    const { color, backgroundColor } = getComputedStyle(element);
    const luminance = (rgb: string) => {
      const [red, green, blue] = rgb.match(/\d+/g)!.slice(0, 3).map(value => {
        const channel = Number(value) / 255;
        return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
      });
      return .2126 * red! + .7152 * green! + .0722 * blue!;
    };
    const values = [luminance(color), luminance(backgroundColor)];
    return (Math.max(...values) + .05) / (Math.min(...values) + .05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
}

/**
 * Rewrite JSON responses in the page (MSW's service worker is out of `page.route`'s reach). Each rule names a path
 * suffix and the body of a `(json) => json` function, run in the page.
 */
async function rewrite(page: Page, rules: { path: string; fn: string }[]) {
  await page.addInitScript(`(() => {
    const rules = [${rules.map((r) => `[${JSON.stringify(r.path)}, (json) => { ${r.fn} }]`).join(",")}];
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
      const rule = (init?.method ?? "GET") === "GET" && rules.find(([path]) => url.pathname.endsWith(path));
      const response = await original(input, init);
      if (!rule || !response.ok) return response;
      const json = await response.json();
      return new Response(JSON.stringify(rule[1](json) ?? json), { status: response.status, headers: { "content-type": "application/json" } });
    };
  })();`);
}
const SERVER_EXAMPLES = [
  { path: `/projects/${project}/tasks`, fn: `json.data.items.find(item => item.id === "${base}").state = "held";` },
  { path: `/tasks/${base}/work`, fn: `return ${JSON.stringify(workExample)};` },
  { path: `/tasks/${base}/history`, fn: `return ${JSON.stringify(historyExample)};` },
];

const observed = Date.parse("2026-11-06T00:00:00Z");
const finished = observed - 1_800_000;
const lastObservation = observed - 120_000;
const nextCheck = observed + 300_000;
const observation = {
  freshness: "current", observed_at_ms: lastObservation, valid_until_ms: nextCheck,
  implementation_finished_at_ms: finished, next_check_at_ms: nextCheck,
};
const queueObservation = {
  ...observation, code: "merge_queued", blocker_owner: "merge_queue", queue_position: 3, checks: { passed: 8, total: 10 },
  pr_url: "https://example.com/fixture/pull/102",
  message: "The tracked PR entered the merge queue.",
};
const blockingTask = { id: id(19), edge_id: id(97), title: "Graph PR #19", task_state: "active", satisfied: false };
const reviewDecision = "00000000-0000-4000-8000-000000000031";

async function statusFixture(page: Page, initial: object, blockers: object[] = []) {
  const held = structuredClone(workExample);
  held.data.readiness.blockers = blockers;
  held.data.readiness.reasons = [
    { ...held.data.readiness.reasons[0], code: "attempt_stopped_not_released", message: "The stopped attempt still holds the task." },
  ];
  await rewrite(page, [{ path: `/tasks/${base}/work`, fn: `
    const work = ${JSON.stringify(held)};
    const next = sessionStorage.getItem("fixture-hold-observation");
    work.data.hold_observation = next ? JSON.parse(next) : ${JSON.stringify(initial)};
    if (work.data.hold_observation?.code === "fixture_ready") {
      delete work.data.hold_observation;
      work.data.readiness = { state: "ready", reasons: [], blockers: [], complete: true };
      work.data.execution = null;
    }
    return work;
  ` }]);
  await page.goto(`/work/${base}?${scope}&view=list`);
}

for (const vp of [{ name: "desktop", width: 1440, height: 900 }, { name: "phone", width: 390, height: 844 }]) {
  const desktop = vp.name === "desktop";
  test.describe(vp.name, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("hold age and progress stay distinct from the latest evidence check", async ({ page }) => {
      const held = structuredClone(workExample);
      held.data.readiness.recovery = {
        action: "review_merged_work_against_current_task_version", owner: "global_supervisor",
        blocked_since: "2026-11-19T20:10:00Z", last_progress_at: "2026-11-19T21:10:00Z",
        last_checked_at: "2026-11-19T21:15:00Z", next_check_at: new Date(Date.now() + 300000).toISOString(),
      };
      await rewrite(page, [{ path: `/tasks/${base}/work`, fn: `return ${JSON.stringify(held)};` }]);
      await page.goto(`/work/${base}?${scope}&view=list`);
      await inspector(page).getByRole("button", { name: /^Status:/ }).click();
      await expect(statusFact(page, "Current action")).toContainText("Review merged work against current task version");
      for (const label of ["Blocked since", "Last progress", "Last evidence check", "Next scheduled check"]) {
        await expect(statusFact(page, label).locator("time")).toBeVisible();
      }
      await noHorizontalScroll(page);
      await axe(page);
      if (evidence) await page.screenshot({ path: `${evidence}/work-hold-age-${vp.name}.png` });
    });

    test("merge queue status exposes its evidence by keyboard and to assistive technology", async ({ page }) => {
      await statusFixture(page, queueObservation);
      const chip = inspector(page).getByRole("button", { name: "Status: Delivering · merge queue #3" });
      await expect(chip).toHaveAttribute("data-tone", "queued");
      await expect(chip).toHaveCSS("color", "rgb(169, 235, 173)");
      await expect(chip).toHaveAttribute("aria-haspopup", "dialog");
      await noHorizontalScroll(page);
      if (evidence) await page.screenshot({ path: `${evidence}/work-merge-queue-chip-${vp.name}.png` });
      await chip.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Task status" });
      await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
      await expect(dialog.getByRole("status")).toHaveText("Delivering · merge queue #3");
      await expect(dialog).toMatchAriaSnapshot(`
        - dialog "Task status":
          - heading "Task status" [level=2]
          - button "Close"
          - status: "Delivering · merge queue #3"
          - term: Next actor
          - definition: Merge queue
          - term: Last observation
          - term: Required checks
          - definition: 8 of 10 checks passed
          - list "Status evidence":
            - listitem:
              - link "Open PR (opens in a new tab)"
          - button "Refresh status"
      `);
      await expect(dialog.getByText("8 of 10 checks passed")).toBeVisible();
      await expect(dialog.getByText("Next actor")).toBeVisible();
      await expect(dialog.getByText("Merge queue", { exact: true })).toBeVisible();
      for (const [label, at] of [["Implementation finished", finished], ["Last observation", lastObservation], ["Next scheduled check", nextCheck]] as const) {
        await expect(statusFact(page, label).locator("time")).toHaveAttribute("datetime", new Date(at).toISOString());
      }
      await expect(dialog.getByRole("link", { name: /Open PR/ })).toHaveAttribute("href", queueObservation.pr_url);
      await page.keyboard.press("Tab");
      await expect(dialog.getByRole("link", { name: /Open PR/ })).toBeFocused();
      await noHorizontalScroll(page);
      await axe(page);
      if (evidence) await page.screenshot({ path: `${evidence}/work-merge-queue-details-${vp.name}.png` });
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(chip).toBeFocused();
      await axe(page);
    });

    test("the badge explains a recorded result awaiting delivery", async ({ page }) => {
      const held = structuredClone(workExample);
      const stopped = held.data.readiness.reasons[0];
      stopped.code = "attempt_stopped_not_released";
      stopped.message = "The stopped attempt holds this task until its result is settled.";
      held.data.readiness.reasons.push({
        code: "result_ready", attempt_id: stopped.attempt_id, result_id: id(98),
        message: "AQ is waiting for required checks on PR #102.",
      });
      await rewrite(page, [{ path: `/tasks/${base}/work`, fn: `return ${JSON.stringify(held)};` }]);
      await page.goto(`/work/${base}?${scope}&view=list`);
      const badge = inspector(page).locator("[data-task-status]");
      await expect(badge).toHaveText("Result recorded · awaiting delivery");
      await expect(section(page, "Status").getByText("AQ is waiting for required checks on PR #102.")).toBeVisible();
      await noHorizontalScroll(page);
      if (evidence) await page.screenshot({ path: `${evidence}/delivery-badge-${vp.name}.png` });
    });

    test("the server's held example names the owner action and keeps AQ's reason", async ({ page }) => {
      await rewrite(page, SERVER_EXAMPLES);
      await page.goto(`/work/${base}?${scope}&view=list`);
      const badge = inspector(page).locator("[data-task-status]");
      await expect(badge).toHaveText("Awaiting owner · cancelled attempt");
      await expect(badge).toHaveAttribute("data-status", "held");
      const status = section(page, "Status");
      await expect(status.getByRole("list", { name: "Why the task is held" }).getByText(holdMessage)).toBeVisible();
      await expect(status.getByText(/AQ isn't running this task/)).toBeVisible();
      await expect(status.locator("[data-held-reason]")).toHaveCount(0);
      await expect(status.getByRole("link", { name: "Open session" })).toBeVisible();
      await expect(status.getByRole("link", { name: "Open terminal" })).toHaveCount(0);
      if (desktop) {
        // The inspected row's bullet follows AQ's held: the stop shape, not Running or Active.
        const row = page.getByRole("list", { name: "Tasks" }).getByRole("link").filter({ hasText: "Contract fixture: task inspection" });
        await expect(row.getByRole("img", { name: "Held" })).toBeVisible();
        await expect(row.locator("[data-status=held]")).toHaveCount(1);
      }
      await noHorizontalScroll(page);
      await axe(page);
      if (evidence) await page.screenshot({ path: `${evidence}/repin-held-${vp.name}.png` });
    });

    test("History shows each change's summary and from → to values from the server's example", async ({ page }) => {
      await rewrite(page, SERVER_EXAMPLES);
      await page.goto(`/work/${base}?${scope}&view=list`);
      const history = section(page, "History");
      await history.getByRole("button", { name: "History", exact: true }).click();
      await history.getByRole("button", { name: "Show all 7 changes" }).click();
      const list = history.getByRole("list", { name: "Change history" });
      await expect(list.locator(":scope > li")).toHaveCount(7);
      await expect(list.locator("[data-field=task_state]").first()).toHaveText(/^State active →\s*to completed$/);
      await expect(list.locator("[data-field=priority]")).toHaveText(/^Priority 0 →\s*to 5$/);
      await expect(list.getByText("added blocks from 00000000")).toBeVisible();
      await expect(list.getByRole("button", { name: "Copy related node ID" })).toBeVisible();
      await history.scrollIntoViewIfNeeded();
      await noHorizontalScroll(page);
      await axe(page);
      if (evidence) await page.screenshot({ path: `${evidence}/repin-history-${vp.name}.png` });
    });

    test("a partial change is marked Partial", async ({ page }) => {
      const partial = structuredClone(historyExample);
      partial.data.items[2].change = { summary: "revision changed", fields: [], edge: null, complete: false };
      await rewrite(page, [SERVER_EXAMPLES[0]!, { path: `/tasks/${base}/history`, fn: `return ${JSON.stringify(partial)};` }]);
      await page.goto(`/work/${base}?${scope}&view=list`);
      const history = section(page, "History");
      await history.getByRole("button", { name: "History", exact: true }).click();
      await history.getByRole("button", { name: "Show all 7 changes" }).click();
      await expect(history.getByText("Partial", { exact: true })).toBeVisible();
    });

    test("W77: an unknown readiness value reads Unknown (value) and the view still works", async ({ page }) => {
      await rewrite(page, [{ path: `/tasks/${approve}/work`, fn: `json.data.readiness.state = "paused";` }]);
      await page.goto(`/work/${approve}?${scope}&view=list`);
      const badge = inspector(page).locator("[data-task-status]");
      await expect(badge).toHaveText(/^Status: Unknown \(paused\)$/);
      await expect(badge).toHaveAttribute("data-status", "unrecognized");
      await expect(section(page, "Status").getByText(/AQ reported the readiness “paused”/)).toBeVisible();
      await expect(page.getByText("Dashboard update required")).toHaveCount(0);
      await noHorizontalScroll(page);
      await axe(page);
    });

    test("task Results show the process outcome; an unknown value reads Unknown (value)", async ({ page }) => {
      await page.goto(`/work/${replay}?${scope}&view=list`);
      const results = section(page, "Results");
      await expect(results.locator("[data-process-outcome]")).toHaveText("Process: Succeeded");
    });

    test("W77: an unknown process outcome reads Unknown (value) instead of failing the Results section", async ({ page }) => {
      await rewrite(page, [{ path: "/api/v1/results", fn: `for (const i of json.data.items) i.revision.process_outcome = "passed";` }]);
      await page.goto(`/work/${replay}?${scope}&view=list`);
      const results = section(page, "Results");
      await expect(results.locator("[data-process-outcome]")).toHaveText("Process: Unknown (passed)");
      await expect(results.locator("[data-process-outcome]")).toHaveAttribute("data-process-outcome", "unrecognized");
      await results.locator("[data-process-outcome]").scrollIntoViewIfNeeded();
      await noHorizontalScroll(page);
      await axe(page);
      if (evidence) await page.screenshot({ path: `${evidence}/repin-outcome-${vp.name}.png` });
    });
  });
}

test("refresh switches the open status between delivery, human, dependency, recovery and capture facts", async ({ page }) => {
  const checks = { ...observation, code: "checks_running", checks: { passed: 8, total: 10 } };
  await statusFixture(page, checks, [blockingTask]);
  const chip = inspector(page).locator("[data-task-status]");
  await expect(chip).toHaveText("Delivering · 8 of 10 checks passed");
  await chipContrast(chip);
  await chip.click();
  const dialog = page.getByRole("dialog", { name: "Task status" });
  const refresh = async (facts: object, label: string, tone: string) => {
    await page.evaluate(value => sessionStorage.setItem("fixture-hold-observation", JSON.stringify(value)), facts);
    await dialog.getByRole("button", { name: "Refresh status" }).click();
    await expect(dialog.getByRole("status")).toHaveText(label);
    await expect(chip).toHaveText(label);
    await expect(chip).toHaveAttribute("data-tone", tone);
    await chipContrast(chip);
  };

  await refresh({ ...observation, code: "branch_missing", blocker_owner: "aq_operator" }, "Delivery blocked · PR branch missing", "blocked");
  await expect(dialog.getByText("AQ operator")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Graph PR #19" })).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Other reported reasons" })).toHaveText(/The stopped attempt still holds the task/);
  await refresh({ ...observation, code: "owner_approval", decision_id: reviewDecision, decision_kind: "review" }, "Awaiting review · owner approval", "waiting");
  await expect(dialog.getByText("Project owner")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Open decision" })).toHaveAttribute("href", new RegExp(`/decisions/${reviewDecision}`));
  await refresh({ ...observation, code: "task_dependency", dependency_task_id: blockingTask.id }, "Waiting on Graph PR #19", "waiting");
  await expect(dialog.getByRole("link", { name: "Graph PR #19" })).toHaveAttribute("href", new RegExp(`/work/${blockingTask.id}`));
  await refresh({ ...observation, code: "recovery_running", recovery_session_id: id(5) }, "Recovering result · attempt running", "recovery");
  await expect(dialog.getByRole("link", { name: "Open recovery attempt" })).toHaveAttribute("href", new RegExp(`/agents/${id(5)}`));
  await refresh({ ...observation, code: "recovery_retry_scheduled", next_retry_at_ms: nextCheck, retry: { number: 2, limit: 3 } }, "Recovering result · retry 2 of 3", "recovery");
  await expect(statusFact(page, "Next scheduled retry").locator("time")).toHaveAttribute("datetime", new Date(nextCheck).toISOString());
  await refresh({ ...observation, code: "recovery_stalled", next_retry_at_ms: null }, "Recovery stalled · no retry scheduled", "blocked");
  await expect(dialog.getByText("None scheduled")).toBeVisible();
  await refresh({ ...checks, freshness: "stale" }, "Progress unconfirmed", "neutral");
  await expect(dialog.getByText("The latest observation is out of date.")).toBeVisible();
  await expect(dialog.getByText(/Last reported status.*8 of 10 checks passed/)).toBeVisible();
  await refresh({ code: "result_capture", freshness: "current" }, "Waiting for result capture", "neutral");
  for (const label of ["Last observation", "Implementation finished", "Next scheduled check"]) {
    await expect(statusFact(page, label)).toHaveText("Unavailable");
  }
  await refresh({ ...observation, code: "delivery_pending", successful_result_id: id(98) }, "Finishing · awaiting delivery", "neutral");
  await page.setViewportSize({ width: 320, height: 700 });
  await noHorizontalScroll(page);
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.evaluate(() => sessionStorage.setItem("fixture-hold-observation", '{"code":"fixture_ready"}'));
  await dialog.getByRole("button", { name: "Refresh status" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Ready");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(chip).toBeFocused();
});
