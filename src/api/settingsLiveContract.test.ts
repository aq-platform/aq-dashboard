import source from "../../contracts/live/settings/source.json";
import { adaptManualFleet } from "../features/agents/swarm/manualFleet";
import { adaptDeliveryLimits } from "./delivery";
import { adaptInternalWork } from "./internalWork";
import { adaptDocumentList, adaptProfileLimits, adaptSelectionDefaults, adaptSnapshot } from "./roleSettings";
import { adaptSwarmSettings } from "./swarmSettings";

/**
 * Every adapter reads its route as a running AQ server answered it. `scripts/capture-settings-contracts.mjs` refreshes
 * these responses (GET only) from a server; a test that fails after a refresh is drift between this dashboard and that
 * server, found before a release ships it. See contracts/live/settings/README.md.
 */
const fixtures = import.meta.glob<unknown>("../../contracts/live/settings/*.json", { eager: true, import: "default" });
const response = (route: string) => fixtures[`../../contracts/live/settings/${route}.json`];

const ROUTES: Record<string, (raw: unknown) => unknown> = {
  "settings.selection-defaults": adaptSelectionDefaults,
  "settings.profiles.limits": adaptProfileLimits,
  "settings.profiles.snapshot": adaptSnapshot,
  "settings.roles": raw => adaptDocumentList("role", raw),
  "settings.intelligence-profiles": raw => adaptDocumentList("intelligence", raw),
  "settings.execution-profiles": raw => adaptDocumentList("execution", raw),
  "settings.delivery-limits": adaptDeliveryLimits,
  "settings.internal-work": adaptInternalWork,
  "settings.swarm": adaptSwarmSettings,
  "manual-agents": adaptManualFleet,
};

test("every captured route has an adapter here, and every adapter a capture", () => {
  expect(Object.keys(ROUTES).sort()).toEqual(source.routes);
});

test.each(Object.entries(ROUTES))("the dashboard reads %s as the server answers it", (route, adapt) => {
  expect(response(route)).toBeDefined();
  expect(() => adapt(response(route))).not.toThrow();
});

// A PUT of these replaces the whole set: a group the page leaves out is reset to its default, so the read keeps all of it.
test.each([
  ["settings.profiles.limits", (raw: unknown) => adaptProfileLimits(raw).limits],
  ["settings.delivery-limits", (raw: unknown) => adaptDeliveryLimits(raw).limits],
] as const)("a save of %s sends back every limit it read", (route, limits) => {
  expect(limits(response(route))).toEqual((response(route) as { limits: unknown }).limits);
});
