import { QueryClient } from "@tanstack/react-query";
import { ContractError } from "../../api/adapters/contract";
import { ApiError } from "../../api/client";
import { retryableReadFailure, retryUnlessMissing } from "./playbookReads";

const busy = new ApiError("http", "busy", { status: 429 }), missing = new ApiError("http", "missing", { status: 404 });
test("playbook reads follow the shared retry policy but report a missing run at once (ISSUE-001 integration)", () => {
  const shared = new QueryClient({ defaultOptions: { queries: { retry: (count: number) => count < 3 } } });
  expect(retryUnlessMissing(shared)(0, busy)).toBe(true); expect(retryUnlessMissing(shared)(3, busy)).toBe(false);
  expect(retryUnlessMissing(shared)(0, missing)).toBe(false);
  expect(retryUnlessMissing(new QueryClient({ defaultOptions: { queries: { retry: false } } }))(0, busy)).toBe(false);
  expect(retryUnlessMissing(new QueryClient())(2, busy)).toBe(true);
});
test("only read failures QueryStatus can retry are shared with the roster retry", () => {
  expect(retryableReadFailure(busy)).toBe(true); expect(retryableReadFailure(missing)).toBe(false);
  expect(retryableReadFailure(new ContractError("bad"))).toBe(false); expect(retryableReadFailure(new ApiError("http", "denied", { status: 403 }))).toBe(false);
});

test("capacity state requires both 429 and the playbook capacity code", async () => {
  const { CAPACITY_BUSY, CONTROL_CAPACITY_BUSY, READ_CAPACITY_BUSY, RUN_CAPACITY_BUSY, capacityBusyMessage, isPlaybookCapacityBusy, playbookCapacityReason } = await import("./playbookReads");
  for (const body of [{ error: "playbook_capacity_exhausted" }, { code: "playbook_capacity_exhausted" }]) {
    expect(isPlaybookCapacityBusy(new ApiError("http", "busy", { status: 429, body }))).toBe(true);
    expect(playbookCapacityReason(new ApiError("http", "busy", { status: 429, body }))).toBe("unknown");
    expect(capacityBusyMessage(new ApiError("http", "busy", { status: 429, body }))).toBe(CAPACITY_BUSY);
    expect(isPlaybookCapacityBusy(new ApiError("http", "other", { status: 503, body }))).toBe(false);
  }
  expect(playbookCapacityReason(new ApiError("http", "busy", { status: 429, body: { code: "playbook_capacity_exhausted", reason: "read_capacity" } }))).toBe("read_capacity");
  expect(capacityBusyMessage(new ApiError("http", "busy", { status: 429, body: { code: "playbook_capacity_exhausted", reason: "read_capacity" } }))).toBe(READ_CAPACITY_BUSY);
  expect(playbookCapacityReason(new ApiError("http", "busy", { status: 429, body: { code: "playbook_capacity_exhausted", reason: "run_capacity" } }))).toBe("run_capacity");
  expect(capacityBusyMessage(new ApiError("http", "busy", { status: 429, body: { code: "playbook_capacity_exhausted", reason: "run_capacity" } }))).toBe(RUN_CAPACITY_BUSY);
  expect(playbookCapacityReason(new ApiError("http", "busy", { status: 429, body: { code: "playbook_capacity_exhausted", reason: "control_capacity" } }))).toBe("control_capacity");
  expect(capacityBusyMessage(new ApiError("http", "busy", { status: 429, body: { code: "playbook_capacity_exhausted", reason: "control_capacity" } }))).toBe(CONTROL_CAPACITY_BUSY);
  expect(isPlaybookCapacityBusy(busy)).toBe(false);
  expect(playbookCapacityReason(busy)).toBeNull();
});
