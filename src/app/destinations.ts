import { PERFORMANCE } from "../api/adapters/performance";

export type DestinationId =
  | "overview"
  | "supervisor"
  | "work"
  | "results"
  | "decisions"
  | "agents"
  | "playbooks"
  | "knowledge"
  | "performance"
  | "settings";

export type Destination = {
  id: DestinationId;
  label: string;
  /** Capability the server must negotiate before this surface reads data; null needs none. */
  capability: string | null;
  /** Work package in docs/plans/0001 that delivers the surface's content. */
  workPackage: string;
  phone: "primary" | "more";
};

/** Order from docs/specs/0002-product-design.md section 3. */
export const DESTINATIONS: readonly Destination[] = [
  { id: "overview", label: "Overview", capability: "dashboard.overview", workPackage: "D04", phone: "primary" },
  { id: "supervisor", label: "Supervisor", capability: "supervisor.history.read", workPackage: "D06", phone: "primary" },
  { id: "agents", label: "Agents", capability: "sessions.read", workPackage: "D04/D07", phone: "primary" },
  { id: "work", label: "Work", capability: "tasks.read", workPackage: "D04", phone: "more" },
  { id: "results", label: "Results", capability: "results.read", workPackage: "D10", phone: "primary" },
  { id: "decisions", label: "Decisions", capability: "decisions.read", workPackage: "D05", phone: "more" },
  { id: "playbooks", label: "Playbooks", capability: "playbooks.inspect", workPackage: "D11", phone: "more" },
  { id: "knowledge", label: "Knowledge", capability: "knowledge.read", workPackage: "D11", phone: "more" },
  { id: "performance", label: "Performance", capability: PERFORMANCE, workPackage: "Fleet performance metrics", phone: "more" },
  { id: "settings", label: "Settings", capability: null, workPackage: "D03", phone: "more" },
];

/** Incomplete surfaces kept out of the navigation; their routes and deep links still work. Empty it to restore them. */
export const NAV_HIDDEN: ReadonlySet<DestinationId> = new Set<DestinationId>(["decisions", "knowledge"]);

export const NAV_DESTINATIONS: readonly Destination[] = navigationDestinations(false);

export function navigationDestinations(hostDecisions: boolean, performance = false): readonly Destination[] {
  return DESTINATIONS.filter(d => (d.id === "decisions" && hostDecisions || !NAV_HIDDEN.has(d.id)) && (d.id !== "performance" || performance));
}

/** Phone bottom bar order: Overview, Results, Supervisor, Agents, then More. */
export const PHONE_PRIMARY: readonly DestinationId[] = (["overview", "results", "supervisor", "agents"] as const).filter((id) => !NAV_HIDDEN.has(id));

export function destination(id: DestinationId): Destination {
  const d = DESTINATIONS.find((x) => x.id === id);
  if (!d) throw new Error(`Unknown destination ${id}`);
  return d;
}
