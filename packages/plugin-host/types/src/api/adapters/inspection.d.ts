import type { ActionDescriptor, Fact, Page, ProcessObservation, Readiness, SessionDetail, SessionSummary, TaskDetail, TaskGraph, TaskSummary, Total } from "../wire/proposed";
import { adaptSessionUsageAnchor } from "./sessionUsage";
import { type RanWithView } from "./swarm";
type Unsupported = "unsupported";
export type TotalView = {
    value: number | null;
    accuracy: Total["accuracy"];
};
export declare function adaptTotal(total: Total): TotalView;
export type PageView<T> = {
    items: T[];
    nextCursor: string | null;
    hasMore: boolean;
    snapshotId: string;
    total: TotalView;
};
export declare function adaptPage<W, V>(page: Page<W>, item: (w: W) => V): PageView<V>;
/** Action kinds this client can present. Anything else is never offered. */
declare const ACTION_KINDS: readonly ["decision.respond", "task.cancel", "operation.reconcile"];
export type ActionView = {
    kind: (typeof ACTION_KINDS)[number] | Unsupported;
    subject: ActionDescriptor["subject"];
    allowed: boolean;
    explanation: string | null;
};
export declare function adaptAction(action: ActionDescriptor): ActionView;
export type ReadinessView = {
    state: Readiness["state"] | Unsupported;
    explanation: string;
};
export type TaskSummaryView = {
    id: string;
    revision: string;
    title: string;
    project: TaskSummary["project"];
    state: TaskSummary["state"] | Unsupported;
    readiness: ReadinessView;
    execution: {
        observation: ProcessObservation | Unsupported;
        observedAt: string | null;
        sessionId: string | null;
        agentLabel: string | null;
    };
    blocker: TaskSummary["blocker"];
    latestResult: {
        id: string;
        revision: string;
        summary: string;
        submittedAt: string;
    } | null;
    updatedAt: string;
};
export declare function adaptTaskSummary(t: TaskSummary): TaskSummaryView;
export type FactView = {
    kind: Fact["kind"] | Unsupported;
    state: Fact["state"] | Unsupported;
    at: string | null;
    receipt: Fact["receipt"];
};
export type TaskDetailView = TaskSummaryView & {
    description: string;
    acceptance: {
        revision: string;
        criteria: string[];
    };
    dependencies: TaskDetail["dependencies"];
    attempts: (Omit<TaskDetail["attempts"][number], "outcome" | "started_at" | "ended_at" | "session_id"> & {
        outcome: TaskDetail["attempts"][number]["outcome"] | Unsupported;
        startedAt: string;
        endedAt: string | null;
        sessionId: string | null;
    })[];
    facts: FactView[];
    actions: ActionView[];
};
export declare function adaptTaskDetail(t: TaskDetail): TaskDetailView;
export type EdgeCategory = "hierarchy" | "dependency" | "informational";
export type TaskGraphView = {
    rootId: string;
    nodes: {
        id: string;
        revision: string;
        title: string;
        state: TaskSummary["state"] | Unsupported;
        readiness: ReadinessView;
    }[];
    edges: {
        from: string;
        to: string;
        type: string;
        category: EdgeCategory;
    }[];
    omitted: {
        nodes: number;
        edges: number;
        reason: string | null;
    };
};
export declare function adaptTaskGraph(g: TaskGraph): TaskGraphView;
export { adaptOverview, type AttentionView, type OverviewView } from "./overview";
declare const EXECUTION_AUTHORITIES: readonly ["offered", "preparing", "granted", "cancelling", "never_granted", "declined", "finished", "unknown"];
type ExecutionAuthority = typeof EXECUTION_AUTHORITIES[number];
declare function lifecycle(value: unknown): {
    startedAt: string | null;
    stoppedAt: string | null;
} | null;
export type SessionView = {
    id: string;
    label: string;
    task: SessionSummary["task"];
    attemptId: string | null;
    project: SessionSummary["project"];
    profile: SessionSummary["profile"];
    authority: SessionSummary["authority"] | Unsupported;
    observation: {
        state: ProcessObservation | Unsupported;
        observedAt: string;
        freshness: "fresh" | "stale";
        /** Server's machine reason for the state (e.g. `no_observation_source`); null when absent. */
        reason: string | null;
        /** Last time the process was seen active / made progress; null when absent or not a string. */
        lastObservationAt: string | null;
        lastProgressAt: string | null;
    };
    wait: SessionSummary["wait"];
    controller: {
        state: SessionSummary["controller"]["state"] | Unsupported;
        label: string | null;
    };
    terminal: SessionSummary["terminal"];
    lifecycle: ReturnType<typeof lifecycle>;
    executionAuthority: ExecutionAuthority | Unsupported | null;
};
export declare function adaptSession(s: SessionSummary, serverTime: string): SessionView;
export type SessionDetailView = SessionView & {
    observationBinding: ReturnType<typeof adaptSessionUsageAnchor>;
    profileRevisions: SessionDetail["profile_revisions"];
    permissions: string[];
    lastActivityAt: string | null;
    lastOutputAt: string | null;
    /** Assignment generation from `session_identity` (decimal string), the nudge's expected generation. */
    generation: string | null;
    /** What the attempt ran with (`ran_with`); null when the session has no such record or it is incomplete. */
    ranWith: RanWithView | null;
};
export declare function adaptSessionDetail(s: SessionDetail, serverTime: string): SessionDetailView;
export type SearchView = {
    snapshotId: string | null;
    sources: import('../wire/overview').SourceObservation[];
    groups: {
        type: string;
        hits: {
            ref: import('../wire/proposed').EntityRef;
            title: string;
            excerpt?: string;
            project?: {
                id: string;
                label: string;
            };
        }[];
        hasMore: boolean;
        nextCursor: string | null;
    }[];
};
export declare function adaptSearch(data: unknown): SearchView;
