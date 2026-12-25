import { stubReactFlowDom } from "../../test/reactFlow";
import axe from "axe-core";
import { createRef } from "react";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ScopedStepInspector, StepDetailFields } from "./ScopedStepInspector";
import { scopedGraphFixture as graph } from "./scopedPlaybookFixtures";
import { RunValues, valueSteps } from "./RunValues";
import { adaptScopedGraph } from "../../api/adapters/scopedPlaybookGraph";
import type { ScopedStep } from "../../api/adapters/scopedPlaybookGraph";
import { GraphCanvas } from "./WorkflowGraph";
import { ScopedWorkflow } from "./ScopedWorkflow";

function renderInspector(step: ScopedStep) {
  const onNavigate = vi.fn();
  return { ...render(<ScopedStepInspector step={step} values={graph.values} chains={graph.chains} headingRef={createRef()} onClose={vi.fn()} onNavigate={onNavigate} />), onNavigate };
}
// Deliberately independent of the renderers: new fixture keys must be represented
// by a visible, populated section, not merely included in the compiled JSON.
function missingDetailKeys(detail: object, root: HTMLElement) {
  return Object.keys(detail).filter(key => {
    const section = root.querySelector(`[data-detail-field="${key}"]`);
    return !section || !section.textContent?.trim();
  });
}
function leaves(value: unknown): string[] {
  if (value === null) return [];
  if (typeof value === "object") return Object.values(value).flatMap(leaves);
  return [String(value)];
}

describe("scoped step inspector", () => {
  for (const step of graph.steps) {
    it(`${step.kind} exposes every populated detail field without disclosure`, () => {
      const { container } = renderInspector(step);
      expect(container.querySelector("details")).toBeNull();
      expect(missingDetailKeys(step.detail, container)).toEqual([]);
      for (const [key, value] of Object.entries(step.detail)) {
        const section = container.querySelector(`[data-detail-field="${key}"]`)!;
        expect(section).toBeVisible();
        for (const leaf of leaves(value)) expect(section.textContent).toContain(leaf);
      }
      expect(screen.getByRole("heading", { name: "Ways out" })).toBeVisible();
      expect(screen.getByText(`Line ${step.source!.line}`)).toBeVisible();
      expect(screen.getByText(step.source!.text)).toBeVisible();
      expect(screen.getByRole("link", { name: "Full reference" })).toHaveAttribute("href", step.reference.url);
      expect(screen.getByRole("heading", { name: `How a ${step.kind} works` })).toBeVisible();
      expect(screen.getByRole("heading", { name: "Compiled step" }).nextElementSibling?.textContent).toBe(JSON.stringify(step.raw, null, 2));
    });
  }
  it("detects an unrendered detail key for every kind", () => {
    for (const step of graph.steps) {
      const { container, unmount } = render(<StepDetailFields step={step} values={graph.values} chains={graph.chains} onNavigate={vi.fn()} />);
      expect(missingDetailKeys({ ...step.detail, omitted: "must be visible" }, container)).toEqual(["omitted"]);
      unmount();
    }
  });
  it("shows the full project comparison, its name and all three decision exits", () => {
    renderInspector(graph.steps.find(step => step.kind === "decide")!);
    expect(screen.getByText('input.project == "project-42"')).toBeVisible();
    expect(screen.getByText("Run input", { exact: false })).toBeVisible();
    expect(screen.getByText("Moon landing", { exact: false })).toBeVisible();
    for (const label of ["true", "false", "unknown"]) expect(screen.getByText(label, { exact: true })).toBeVisible();
  });
  it("shows every call input type, returned shape and exit, including missing exits", () => {
    renderInspector(graph.steps.find(step => step.kind === "call")!);
    const input = screen.getByRole("heading", { name: "Passes in" }).parentElement!;
    for (const text of ["project", "revision", "string", "integer", "Run input", "invoke"]) expect(input.textContent).toContain(text);
    const outcomes = screen.getByRole("heading", { name: "Gets back" }).parentElement!;
    for (const text of ["landed", "location", "success", "aborted", "reason", "abort", "null", "Missing exit for outcome unmapped"]) expect(outcomes.textContent).toContain(text);
    expect(screen.getByRole("heading", { name: "Writes" }).parentElement).toHaveTextContent("landing");
  });
  it("shows join chain position and navigates to the writer", () => {
    const { onNavigate } = renderInspector(graph.steps.find(step => step.kind === "join")!);
    expect(screen.getByText(/Step 2 of 3 branching on the answer to Publish/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "invoke" }));
    expect(onNavigate).toHaveBeenCalledWith("invoke");
  });
  it("keeps long input and outcome lists complete", () => {
    const step = structuredClone(graph.steps.find(step => step.kind === "call")!);
    if (step.kind !== "call") throw new Error("fixture kind");
    step.detail.input = Array.from({ length: 30 }, (_, i) => ({ ...step.detail.input[0]!, name: `field-${i}` }));
    step.detail.outcomes = Array.from({ length: 30 }, (_, i) => ({ ...step.detail.outcomes[0]!, name: `outcome-${i}` }));
    renderInspector(step);
    for (let i = 0; i < 30; i++) {
      expect(screen.getByText(`field-${i}`, { exact: true })).toBeVisible();
      expect(screen.getByText(`outcome-${i}`, { exact: true })).toBeVisible();
    }
  });
  it("shows null fields explicitly", () => {
    const step = structuredClone(graph.steps.find(step => step.kind === "wait")!);
    if (step.kind !== "wait") throw new Error("fixture kind");
    step.detail = { event: "event", correlation: null, deadline_ms: null, bind: null };
    renderInspector(step);
    expect(screen.getByText("None")).toBeVisible();
    expect(screen.getByText("null")).toBeVisible();
    expect(screen.getByText("No stored value.")).toBeVisible();
  });
  it("names every graph button with its visible kind, start badge and title", () => {
    render(<ScopedWorkflow graph={graph} />);
    const names = ["Command Start Publish", "Decision Inspect decide", "Wait Inspect wait", "Call playbook Inspect call", "Join Inspect join", "Loop Inspect for_each", "Finish Inspect return"];
    for (const [index, name] of names.entries()) {
      const node = screen.getByRole("button", { name });
      expect(node).toHaveClass("react-flow__node-step");
      expect(node).toHaveTextContent(name);
      expect(node.querySelector("strong")).toHaveTextContent(graph.steps[index]!.title);
      expect(node.querySelector(".kind")).toHaveTextContent(["Command", "Decision", "Wait", "Call playbook", "Join", "Loop", "Finish"][index]!);
      expect(node.querySelector(".start") !== null).toBe(index === 0);
    }
  });
  it("selects a value and highlights precisely its writer and readers in the graph", () => {
    const adapted = adaptScopedGraph(graph, graph.artifact).graph!;
    const { container } = render(<GraphCanvas graph={adapted} start="invoke" vertical={false} />);
    fireEvent.click(screen.getByRole("button", { name: "draft" }));
    expect(screen.getByRole("button", { name: "draft" })).toHaveAttribute("aria-pressed", "true");
    const highlighted = [...container.querySelectorAll('[data-value-related="true"]')].map(card => card.closest("[data-id]")?.getAttribute("data-id")).sort();
    expect(highlighted).toEqual(["call", "invoke", "join"]);
    fireEvent.click(screen.getByRole("button", { name: "draft" }));
    expect(container.querySelectorAll('[data-value-related="true"]')).toHaveLength(0);
  });
  it("connects the scoped library graph to the inspector and value selection", () => {
    const { container } = render(<ScopedWorkflow graph={graph} />);
    fireEvent.click(screen.getByRole("button", { name: "Call playbook Inspect call" }));
    const inspector = screen.getByRole("complementary", { name: "Step details" });
    expect(missingDetailKeys(graph.steps.find(step => step.kind === "call")!.detail, inspector)).toEqual([]);
    expect(inspector.querySelector("details")).toBeNull();
    expect(within(inspector).getByRole("heading", { name: "Inspect call" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "draft" }));
    expect([...container.querySelectorAll('[data-value-related="true"]')].map(node => node.closest("[data-id]")?.getAttribute("data-id")).sort()).toEqual(["call", "invoke", "join"]);
    fireEvent.click(screen.getByRole("button", { name: "draft" }));
    expect(container.querySelectorAll('[data-value-related="true"]')).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Close step details" }));
    expect(screen.queryByRole("complementary", { name: "Step details" })).toBeNull();
    expect(screen.getByRole("button", { name: "Call playbook Inspect call" })).toHaveFocus();
  });
  it("includes all writers, reader paths and shapes in the values table", () => {
    const onSelect = vi.fn();
    render(<RunValues values={graph.values} selected={null} onSelect={onSelect} onNavigate={vi.fn()} />);
    const table = screen.getByRole("table");
    for (const value of graph.values) {
      const row = within(table).getByRole("button", { name: value.name }).closest("tr")!;
      for (const leaf of leaves(value)) expect(row.textContent).toContain(leaf);
      expect([...valueSteps(value)]).toEqual([...new Set([...value.written_by, ...value.read_by.map(reader => reader.step_id)])]);
    }
  });
});

// axe runs structural WCAG checks in jsdom. Browser coverage below additionally
// checks contrast and reflow; jsdom cannot measure either.
it("has no structural WCAG A/AA violations across all kind renderers and values", async () => {
  for (const step of graph.steps) {
    const { container, unmount } = render(<main><h1>Playbook fixture</h1><ScopedStepInspector step={step} values={graph.values} chains={graph.chains} headingRef={createRef()} onNavigate={vi.fn()} onClose={vi.fn()} /><RunValues values={graph.values} selected={null} onSelect={vi.fn()} onNavigate={vi.fn()} /></main>);
    const results = await axe.run(container, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }, rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map(violation => violation.id)).toEqual([]);
    unmount();
  }
});

let restoreGraphDom: () => void;
beforeAll(() => { restoreGraphDom = stubReactFlowDom(); });
afterAll(() => restoreGraphDom());
