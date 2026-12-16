/** A level and one of its candidates. The server refuses any other selection fields. */
export type IntelligenceSelection = {
    profile_id: string;
    candidate_id: string;
};
/** One entry per level candidate a logged-in harness can run. */
export type LaunchProfile = IntelligenceSelection & {
    name: string;
    provider: string;
    model: string;
    reasoning: string;
    harness: string;
    snapshot_digest?: string;
};
export declare const launchProfileKey: (profile: IntelligenceSelection) => string;
export declare const selectionOf: ({ profile_id, candidate_id }: IntelligenceSelection) => IntelligenceSelection;
export type ManualAgent = {
    id: string;
    node_id: string;
    project_id: string;
    spec: {
        project_name: string;
        repository_id: string;
        provider: string;
        model: string;
        reasoning?: string;
        harness?: string;
        intelligence_profile?: IntelligenceSelection;
        profile_name?: string;
    };
    status: "pending" | "preparing" | "running" | "stopping" | "stopped" | "failed";
    stage: string;
    desired_running: boolean;
    created_at_ms: number;
    updated_at_ms: number;
    worker_seen_at_ms: number | null;
    uncertain?: boolean;
};
export type ManualFleet = {
    launch_profiles: LaunchProfile[];
    sessions: ManualAgent[];
    /** `repositories` is absent since workers take each repository from the server's offer: such a worker serves every project. */
    workers: {
        node_id: string;
        max_slots: number;
        repositories?: string[];
        providers: string[];
        observed_at_ms: number;
    }[];
    slots: {
        node_id: string;
        project_id: string;
        slots: number;
        revision: number;
    }[];
    projects: {
        id: string;
        name: string;
        repository_id: string;
    }[];
    server_time_ms: number;
};
export declare function validLaunchProfile(profile: unknown): profile is LaunchProfile;
export declare function manualAgent(value: unknown): value is ManualAgent;
export declare function servesProject(worker: ManualFleet["workers"][number], project: {
    repository_id: string;
}): boolean;
export declare function adaptManualFleet(raw: unknown): ManualFleet;
