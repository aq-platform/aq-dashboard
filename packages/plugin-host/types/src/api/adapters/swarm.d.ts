import type { Swarm } from "../wire/swarm";
/**
 * The swarm read is polled; aq-server offers no event stream for it. Each response is fresh for five seconds
 * (`observation.fresh_until`), and tasks can start and finish within ten, so two seconds keeps the page inside
 * the freshness window with a poll to spare. Polling stops while the tab is hidden (the query client's default).
 */
export declare const SWARM_POLL_MS = 2000;
export type HoldReasonView = {
    code: string;
    message: string;
    remedy: string | null;
};
export type LoadView = {
    source: "linux" | "windows_host" | "unknown";
    hostProbe: "not_applicable" | "fresh" | "stale" | "missing";
    cpuPercent: number;
    memoryPercent: number;
    cpuAvgPercent: number | null;
    memoryAvgPercent: number | null;
    samples: number;
    observedAt: string;
    fresh: boolean;
};
export type AgentView = {
    manual?: import("../../features/agents/swarm/manualAgents").ManualAgent;
    sessionId: string;
    attemptId: string;
    task: {
        id: string;
        title: string;
    } | null;
    project: {
        id: string;
        label: string;
    };
    provider: string | null;
    model: string | null;
    harness: string | null;
    intelligenceClass: "fast" | "standard" | "deep" | null;
    routingProfile?: {
        id: string;
        displayName: string;
    } | null;
    terminalId: string | null;
    startedAt: string | null;
    /** Where the attempt is, when the server says; absent from a server that lists only running agents. */
    phase?: "starting" | "running" | "finishing";
    /** What the attempt ran with: from the swarm row when it carries it, else from the task's work read. */
    ranWith?: RanWithView | null;
    /** Last terminal output, when the read carries it. Output is not progress. */
    lastOutputAt?: string | null;
    /** The node slot the attempt holds, from one; absent from a row that names none. */
    slot?: number;
};
export type RanWithView = {
    role: string;
    level: string;
    provider: string;
    model: string;
    reasoning: string;
    harness: string;
};
type InventoryRejectionView = {
    requestId: string;
    observedAt: string;
    stage: string;
    status: number;
    code: string;
};
export type NodeView = {
    capabilityObservedAt?: string | null;
    inventoryRejection?: InventoryRejectionView | null;
    id: string;
    name: string;
    health: "online" | "offline" | "revoked" | "unknown";
    service: "running" | "stopped" | "draining" | "unreported";
    serviceSince: string | null;
    backendKind: string | null;
    workerVersion: string;
    sandboxTemplates: string[];
    agentChannel: "ready" | "unavailable" | "unreported";
    lastSeenAt: string | null;
    /** `held`: slots an attempt holds for which the read names no agent (occupied minus the agents listed). */
    slots: {
        total: number | null;
        occupied: number;
        idle: number | null;
        held?: number;
        scope?: string;
        target?: number;
    };
    /** The node's slot count as the server reports it (`slots.total`); absent when it reports none. The interactive fleet's per-project limits never replace it. */
    capacity?: number;
    holding: HoldReasonView[];
    agents: AgentView[];
};
export type MachineControlView = {
    desired: "running" | "draining" | "stopped";
    generation: string;
    since: string | null;
    pendingHandoffs: number;
};
export type OwnerAvailabilityView = {
    state: "unset" | "on" | "off";
    generation: string;
    since: string | null;
    note: string | null;
};
export type MachineView = {
    id: string;
    label: string;
    kind: "local" | "cloud" | "unknown";
    state: "online" | "holding" | "offline" | "stopped" | "booting" | "unknown";
    holding: HoldReasonView[];
    lastSeenAt: string | null;
    load: LoadView | null;
    hardware: {
        logicalCpus: number | null;
        memoryTotalBytes: number;
        diskTotalBytes: number | null;
        diskFreeBytes: number | null;
    } | null;
    agentMax: number | null;
    cost: {
        currency: string;
        microsPerHour: number;
        startedAt: string;
    } | null;
    control: MachineControlView | null;
    controlUnrecognised: boolean;
    nodes: NodeView[];
};
export type WaitingAgentView = {
    taskId: string;
    title: string;
    project: {
        id: string;
        label: string;
    };
    provider: string | null;
    intelligenceClass: "fast" | "standard" | "deep" | null;
    reasons: HoldReasonView[];
    since: string | null;
};
export type SwarmView = {
    serverTime: string;
    server: {
        version: string;
        sourceRevision: string;
        runningAgents: number | null;
        ownerAvailability: OwnerAvailabilityView | null;
    };
    machines: MachineView[];
    waiting: {
        reasons: HoldReasonView[];
        agents: WaitingAgentView[];
    };
};
/** Keep the active sandbox decision ahead of generic limits and service controls in compact summaries. */
export declare function holdPriority(hold: HoldReasonView): 0 | 1 | 2;
/** Legacy servers did not report the routing profile; preserve their display label. */
export declare function agentClassLabel(agent: AgentView): string;
/** The six facts the page shows, or null when any is missing: a partial record is not shown as a whole one. */
export declare function adaptAgentRanWith(v: unknown): RanWithView | null;
/** Unknown fields and unknown enum values degrade (to "unknown", null or "unreported"); a malformed shape is a contract error. */
export declare function adaptSwarm(raw: Swarm, serverTime: string): SwarmView;
export {};
