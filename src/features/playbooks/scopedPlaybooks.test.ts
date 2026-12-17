import { afterEach, expect, it, vi } from "vitest";
import { scopedGraphFixture } from "./scopedPlaybookFixtures";
import { adaptScopedGraph } from "../../api/adapters/scopedPlaybookGraph";

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

it("keeps the legacy mock contract when the compile-time flag is unset", async () => {
  vi.stubEnv("VITE_SCOPED_PLAYBOOKS", undefined);
  vi.resetModules();
  const { scopedPlaybooks } = await import("./scopedPlaybooks");
  const { definitionGraph } = await import("../../mocks/playbookFixtureData");
  expect(scopedPlaybooks).toBe(false);
  expect(definitionGraph("ok", "fixture")).toMatchObject({ api_version: "playbooks-definition-graph-1", graph: null });
});

it("opts into the supplied Graph contract without description Markdown", async () => {
  vi.stubEnv("VITE_SCOPED_PLAYBOOKS", "true");
  vi.resetModules();
  const { scopedPlaybooks } = await import("./scopedPlaybooks");
  const { definitionGraph } = await import("../../mocks/playbookFixtureData");
  expect(scopedPlaybooks).toBe(true);
  const raw = definitionGraph("ok", scopedGraphFixture.artifact);
  expect(raw).not.toHaveProperty("description_markdown");
  const result = adaptScopedGraph(raw, scopedGraphFixture.artifact);
  expect(result.descriptionMarkdown).toBeNull();
  expect(result.graph?.steps.size).toBe(7);
  expect(result.graph?.values).toEqual(scopedGraphFixture.values);
  expect(result.graph?.chains).toEqual(scopedGraphFixture.chains);
  for (const step of scopedGraphFixture.steps) expect(result.graph?.steps.get(step.id)?.scoped).toEqual(step);
});

it("keeps every normal and error transition while omitting terminal edges from layout", () => {
  const { graph } = adaptScopedGraph(scopedGraphFixture, scopedGraphFixture.artifact);
  expect(graph?.steps.get("decide")?.transitions.map(exit => exit.label)).toEqual(["true", "false", "unknown", "On error"]);
  expect(graph?.steps.get("return")?.transitions).toEqual([{ label: "On error", to: "return", error: true }]);
  expect(graph?.steps.get("return")?.scoped?.exits[0]?.ends_run).toBe(true);
});

it("reads the compiled entry point record returned by the library", () => {
  const graph = { ...scopedGraphFixture, entries: { main: { start: "invoke", input: {}, outcomes: {} } } };
  expect(adaptScopedGraph(graph, graph.artifact).graph?.entries.get("main")).toBe("invoke");
  graph.entries.main.start = "absent";
  expect(() => adaptScopedGraph(graph, graph.artifact)).toThrow("Invalid scoped playbook graph");
});
