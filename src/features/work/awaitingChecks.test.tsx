import { readFileSync } from "node:fs";
import { act, render, renderHook, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import fixtures from "../../test/fixtures/awaiting-checks.json";
import { adaptListReadiness } from "../../api/adapters/taskListReadiness";
import { listStatus, rowStatus, type TaskStatus } from "./labels";
import { queueDeadline, queueStatus, useQueueClock } from "./mergeQueue";
import { GanttCanvas } from "./gantt/GanttCanvas";
import { ganttTaskPriority } from "./gantt/ganttData";
import { layoutGantt } from "./gantt/ganttLayout";

// Seven cases from aq-server d026f66b0469a043b33444f9885bbdbdb6dc236e,
// protocol/human-graph/v1/examples/awaiting-checks.json (pinned assignment).
const now = 1800000000000;
afterEach(() => vi.useRealTimers());

test.each(fixtures)("server fixture $case uses only reason.code and expiry", fixture => {
  const task = { ...adaptListReadiness(fixture), task_state: "active" };
  const status = queueStatus(listStatus(task), task.reason, now);
  expect(status).toBe(fixture.case === "enqueued" ? "merge_queued" : ["pending", "running"].includes(fixture.case) ? "awaiting_checks" : "held");
  expect(task.state).toBe("held");
  if (fixture.case === "failed") expect(rowStatus(status, task.reason)).toBe("Held · checks failed");
});

test.each(["awaiting_checks", "merge_queued"])("%s needs current evidence and held readiness", code => {
  const reason = { code, valid_until_ms: now + 60_000 };
  expect(queueStatus("held", reason, now + 59_999)).toBe(code);
  // Sixty seconds is the normal server TTL, not a client-invented cutoff.
  expect(queueStatus("held", { code, valid_until_ms: now + 60_001 }, now)).toBe(code);
  expect(queueStatus("held", reason, now + 60_000)).toBe("held");
  expect(queueStatus("held", reason, now + 60_001)).toBe("held");
  for (const expiry of [undefined, NaN, Infinity, now - 1, now, now + 0.5])
    expect(queueStatus("held", { code, valid_until_ms: expiry }, now)).toBe("held");
  for (const state of ["ready", "running", "waiting", "draft", "completed", "canceled", "unknown"] as const)
    expect(queueStatus(state, reason, now)).toBe(state);
  expect(rowStatus("held", reason)).toBe("Held");
});

test("older and unknown server reasons retain held rendering", () => {
  expect(ganttTaskPriority("awaiting_checks")).toBe(ganttTaskPriority("held"));
  for (const reason of [undefined, null, {}, { valid_until_ms: now + 1000 }])
    expect(queueStatus("held", adaptListReadiness({ state: "held", reason }).reason, now)).toBe("held");
  expect(queueStatus("held", { code: "future_code", valid_until_ms: now + 1000 }, now)).toBe("held");
  expect(queueStatus("held", { code: "awaiting_checks" }, now)).toBe("held");
});

test("expiry removes the visual reason and refreshes task reads; retained/offline reads stay held", () => {
  vi.useFakeTimers(); vi.setSystemTime(now);
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const reason = { code: "awaiting_checks", valid_until_ms: now + 1000 };
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result, rerender } = renderHook(({ retained }) => queueStatus("held", reason, useQueueClock([queueDeadline(reason)], retained)), { wrapper, initialProps: { retained: false } });
  expect(result.current).toBe("awaiting_checks");
  rerender({ retained: true }); expect(result.current).toBe("held");
  rerender({ retained: false }); expect(result.current).toBe("awaiting_checks");
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  act(() => window.dispatchEvent(new Event("offline"))); expect(result.current).toBe("held");
  online.mockRestore(); act(() => window.dispatchEvent(new Event("online")));
  expect(result.current).toBe("awaiting_checks");
  act(() => vi.advanceTimersByTime(1000));
  expect(result.current).toBe("held"); expect(invalidate).toHaveBeenCalledTimes(1);
  client.clear();
});

test("Gantt shows the distinct icon, tooltip and delivery legend", () => {
  const status: TaskStatus = "awaiting_checks";
  const layout = layoutGantt([{ project: { id: "p", label: "Project" }, tasks: [{ id: "t", title: "Checks pending", status, storyPoints: 2 }], dependencies: [], partial: false, read: 1, continuation: null }], false, "");
  const { container } = render(<MemoryRouter><GanttCanvas layout={layout} compact={false} linkTo={() => "/work/t"} /></MemoryRouter>);
  expect(container.querySelector('[data-task-id="t"]')).toHaveAttribute("data-status", "awaiting_checks");
  expect(screen.getByRole("link", { name: /Checks pending/ })).toHaveAttribute("title", expect.stringContaining("Awaiting checks"));
  expect(container.querySelector(".lucide-clock-check")).toBeInTheDocument();
  expect(screen.getByRole("list", { name: "Delivery status legend" })).toHaveTextContent("HeldAwaiting checksIn merge queue");
});

function luminance(hex: string) {
  const rgb = hex.match(/\w\w/g)!.map(c => parseInt(c, 16) / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return rgb[0]! * 0.2126 + rgb[1]! * 0.7152 + rgb[2]! * 0.0722;
}
test("lime status text meets WCAG AA on light and dark surfaces", () => {
  const css = readFileSync("src/components/tokens.css", "utf8");
  const [, light, dark] = css.match(/--color-status-awaiting-checks: light-dark\(#(\w{6}), #(\w{6})\)/)!;
  for (const [fg, bg] of [[light!, "ffffff"], [light!, "eef1f5"], ...["111418", "191f26", "222a34"].map(bg => [dark!, bg])]) {
    const values = [luminance(fg!), luminance(bg!)].sort((a, b) => a - b);
    expect((values[1]! + 0.05) / (values[0]! + 0.05)).toBeGreaterThanOrEqual(4.5);
  }
});
