export type DestinationId = "overview" | "supervisor" | "work" | "results" | "decisions" | "agents" | "playbooks" | "knowledge" | "performance" | "settings";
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
export declare const DESTINATIONS: readonly Destination[];
/** Incomplete surfaces kept out of the navigation; their routes and deep links still work. Empty it to restore them. */
export declare const NAV_HIDDEN: ReadonlySet<DestinationId>;
export declare const NAV_DESTINATIONS: readonly Destination[];
export declare function navigationDestinations(hostDecisions: boolean, performance?: boolean): readonly Destination[];
/** Phone bottom bar order: Overview, Results, Supervisor, Agents, then More. */
export declare const PHONE_PRIMARY: readonly DestinationId[];
export declare function destination(id: DestinationId): Destination;
