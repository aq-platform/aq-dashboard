import { act, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { LoadMoreProjects } from "./DependencyGantt";

/** A controllable IntersectionObserver: tests decide when and what each observer reports. */
class FakeObserver {
  static all: FakeObserver[] = [];
  connected = false;
  constructor(private readonly callback: IntersectionObserverCallback) { FakeObserver.all.push(this); }
  observe() { this.connected = true; }
  disconnect() { this.connected = false; }
  unobserve() {}
  takeRecords() { return []; }
  report(isIntersecting: boolean) {
    if (!this.connected) return;
    act(() => this.callback([{ isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
  }
  static live() { return FakeObserver.all.filter(observer => observer.connected); }
}

beforeEach(() => {
  FakeObserver.all = [];
  vi.stubGlobal("IntersectionObserver", FakeObserver);
});
afterEach(() => vi.unstubAllGlobals());

test("an observation made while projects are still loading does not load more once they settle", () => {
  const load = vi.fn();
  const view = render(<LoadMoreProjects more={{ remaining: 3, load }} busy />);
  expect(screen.getByRole("button", { name: "Loading projects…" })).toBeDisabled();
  // Some projects have arrived; the short partial tracks leave the button in view.
  FakeObserver.live().forEach(observer => observer.report(true));

  // The last project arrives and pushes the button out of view before any new observation.
  view.rerender(<LoadMoreProjects more={{ remaining: 3, load }} busy={false} />);
  expect(load).not.toHaveBeenCalled();
  const settled = FakeObserver.live().at(-1);
  expect(settled).toBeDefined();
  settled!.report(false);
  expect(load).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Load more projects (3 more)" })).toBeEnabled();

  // Scrolling to the end loads exactly one batch.
  settled!.report(true);
  settled!.report(true);
  expect(load).toHaveBeenCalledTimes(1);
});

test("the next batch is observed afresh, so a still-visible button keeps loading", () => {
  const load = vi.fn();
  const view = render(<LoadMoreProjects more={{ remaining: 6, load }} busy={false} />);
  FakeObserver.live()[0]!.report(true);
  expect(load).toHaveBeenCalledTimes(1);

  view.rerender(<LoadMoreProjects more={{ remaining: 2, load }} busy />);
  expect(FakeObserver.live()).toHaveLength(0);
  view.rerender(<LoadMoreProjects more={{ remaining: 2, load }} busy={false} />);
  FakeObserver.live()[0]!.report(true);
  expect(load).toHaveBeenCalledTimes(2);
});
