import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { ComponentProps } from "react";
import { adaptTaskWork } from "../taskReadiness";
import { StatusBadge } from "./TaskStatusBadge";
import { LongText } from "./common";
import { taskHoldStatus } from "./taskHoldStatus";
import { checkpointReceipt, checkpointTime, decisionId, nextCheck, recoveryFixtures } from "./taskRecovery.fixtures";

vi.mock("../../../app/session", () => ({ useSession: () => ({ bootstrap: { capability: () => ({ enabled: true }) } }) }));

function adapted(recovery?: unknown) {
  const receipt = checkpointReceipt(recovery);
  return adaptTaskWork(receipt, receipt.project.id, receipt.data.task_id);
}

function show(recovery?: unknown) {
  const data = adapted(recovery);
  const query = { data, dataUpdatedAt: checkpointTime, isError: false, isFetching: false, refetch: vi.fn() } as unknown as ComponentProps<typeof StatusBadge>["query"];
  render(<MemoryRouter><StatusBadge query={query} lifecycle="active" ended="finished" search={`?scope=project:${data.project.id}`} /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /^Status:/ }));
  return screen.getByRole("dialog", { name: "Task status" });
}

test.each([
  ["worker", "AQ worker", "Reconciling checkpoint"],
  ["supervisor", "AQ supervisor", "Inspect checkpoint"],
  ["owner", "Project owner", "Review recovery"],
] as const)("%s recovery has accessible owner, action, reason and schedule", (key, owner, action) => {
  const dialog = show(recoveryFixtures[key]);
  const facts = within(dialog);
  expect(facts.getByText("Recovery owner").nextElementSibling).toHaveTextContent(owner);
  expect(facts.getByText("Current action").nextElementSibling).toHaveTextContent(action);
  expect(facts.getByText("The stopped attempt is waiting for checkpoint reconciliation.")).toBeVisible();
  const schedule = facts.getByText("Next scheduled check").nextElementSibling!;
  if (key === "owner") {
    expect(schedule).toHaveTextContent("None scheduled");
    expect(facts.getByRole("status")).toHaveTextContent("Waiting on you");
    expect(facts.getByRole("link", { name: "Open decision" })).toHaveAttribute("href", expect.stringContaining(`/decisions/${decisionId}?scope=project`));
  } else {
    expect(schedule.querySelector("time")).toHaveAttribute("dateTime", new Date(nextCheck).toISOString());
    expect(facts.queryByText("Waiting on you")).not.toBeInTheDocument();
    expect(facts.queryByRole("link", { name: "Open decision" })).not.toBeInTheDocument();
  }
});

test("older servers preserve their hold reason without inventing recovery facts", () => {
  const dialog = show();
  expect(within(dialog).getByRole("status")).toHaveTextContent("Waiting for result capture");
  expect(within(dialog).queryByText("Recovery owner")).not.toBeInTheDocument();
  expect(within(dialog).getByText("Next scheduled check").nextElementSibling).toHaveTextContent("Unavailable");
});

test.each([null, undefined, { id: "invalid", kind: "review" }, { id: decisionId, kind: "unknown" }])("owner without a valid open decision is not waiting on you: %j", open_decision => {
  const work = adapted({ ...recoveryFixtures.owner, open_decision }).data;
  expect(taskHoldStatus(work, "finished", checkpointTime, checkpointTime, false)?.status.label).not.toBe("Waiting on you");
});

test("optional malformed recovery fields leave the work read usable", () => {
  for (const recovery of [null, "unavailable", { owner: 42, action: [], next_check_at: "invalid", open_decision: {} }]) {
    expect(adapted(recovery).data.state).toBe("held");
  }
  expect(adapted({ next_check_at: "invalid" }).data.recovery?.next_check_at_ms).toBeUndefined();
  expect(adapted(recoveryFixtures.worker).data.recovery).toMatchObject({ owner: "worker", next_check_at_ms: nextCheck });
  expect(adapted({ next_check_at: nextCheck }).data.recovery?.next_check_at_ms).toBe(nextCheck);
});

test("missing recovery details are explicitly unavailable and a worker decision is not an owner wait", () => {
  const dialog = show({ open_decision: recoveryFixtures.owner.open_decision });
  for (const label of ["Recovery owner", "Current action", "Next scheduled check"]) {
    expect(within(dialog).getByText(label).nextElementSibling).toHaveTextContent("Unavailable");
  }
  const work = adapted({ ...recoveryFixtures.worker, open_decision: recoveryFixtures.owner.open_decision }).data;
  expect(taskHoldStatus(work, "finished", checkpointTime, checkpointTime, false)?.status.label).not.toBe("Waiting on you");
});

test("the dialog advances a scheduled inspection into a last reported check using the server clock", () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  try {
    const dialog = show(recoveryFixtures.supervisor);
    expect(within(dialog).queryByText("Last reported check time")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(65_000));
    expect(within(dialog).getByText("Next scheduled check").nextElementSibling).toHaveTextContent("Unavailable");
    expect(within(dialog).getByText("Last reported check time").nextElementSibling?.querySelector("time"))
      .toHaveAttribute("dateTime", new Date(nextCheck).toISOString());
    expect(within(dialog).queryByText("Waiting on you")).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

test("a passed inspection time stays a reported check, never a retry or owner decision", () => {
  const hold = taskHoldStatus(adapted(recoveryFixtures.supervisor).data, "finished", checkpointTime, nextCheck + 1, false)!;
  expect(hold.checkAt).toBe(nextCheck);
  expect(hold.retryAt).toBeUndefined();
  expect(hold.status.label).not.toBe("Waiting on you");
  const retained = taskHoldStatus(adapted(recoveryFixtures.owner).data, "finished", checkpointTime, checkpointTime, true)!;
  expect(retained.status.label).toBe("Progress unconfirmed");
});

test("reads independent recovery timestamps without substituting a refresh for progress", () => {
  const dialog = show({
    ...recoveryFixtures.supervisor,
    blocked_since: checkpointTime - 90000,
    last_progress_at: new Date(checkpointTime - 30000).toISOString(),
    last_checked_at: checkpointTime,
  });
  const facts = within(dialog);
  for (const [label, delta] of [["Blocked since", 90000], ["Last progress", 30000], ["Last evidence check", 0]] as const) {
    expect(facts.getByText(label).nextElementSibling!.querySelector("time"))
      .toHaveAttribute("datetime", new Date(checkpointTime - delta).toISOString());
  }
  expect(facts.queryByText("Last observation")).not.toBeInTheDocument();
});

test("older or malformed receipts keep the observation and omit unknown recovery times", () => {
  const facts = within(show({ ...recoveryFixtures.worker, last_checked_at: -1, last_progress_at: "invalid" }));
  expect(facts.getByText("Last observation")).toBeVisible();
  for (const label of ["Blocked since", "Last progress", "Last evidence check"]) {
    expect(facts.queryByText(label)).not.toBeInTheDocument();
  }
});

test("a long message is clamped with its full text one click away; a short one has no control", () => {
  const { rerender } = render(<LongText text={"m".repeat(513)} />);
  const message = screen.getByText("m".repeat(513));
  expect(message).toHaveAttribute("data-clamped", "true");
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  expect(message).not.toHaveAttribute("data-clamped");
  rerender(<LongText text="short" />);
  expect(screen.queryByRole("button")).toBeNull();
});
