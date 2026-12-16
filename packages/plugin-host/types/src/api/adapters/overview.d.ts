import type { Overview, SourceObservation } from '../wire/overview';
import type { EntityRef } from '../wire/proposed';
import { type TotalView } from './inspection';
declare const KINDS: readonly ['decision', 'question', 'blocked', 'failed', 'uncertain_operation', 'worker_offline', 'internal_work'];
/** Where an attention item comes from, for kinds whose title does not say. Internal work items open the affected item. */
export declare const ATTENTION_SOURCE_LABEL: Partial<Record<AttentionView['kind'], string>>;
export type AttentionView = {
    dismissible?: boolean;
    id: string;
    kind: typeof KINDS[number] | 'unsupported';
    title: string;
    project: {
        id: string;
        label: string;
    } | null;
    reason: string;
    impact: string;
    since: string | null;
    subject: EntityRef;
    action: {
        kind: string;
        allowed: boolean;
        explanation: string | null;
        subject: EntityRef;
    } | null;
};
export type OverviewView = {
    counts: Record<keyof Overview['counts'], TotalView>;
    attention: AttentionView[];
    inMotion: {
        project: Overview['in_motion'][number]['project'];
        running: TotalView;
        nextConstraint: {
            kind: string;
            explanation: string;
        } | null;
        lastProgressAt: string | null;
    }[];
    recentOutcomes: {
        subject: EntityRef & {
            title: string;
        };
        project: {
            id: string;
            label: string;
        };
        outcome: string;
        at: string;
    }[];
    sources: SourceObservation[];
};
/** Validate source observations before a partial result reaches a rendered view. */
export declare function adaptSources(input: unknown): SourceObservation[];
/**
 * Open decisions (reviews and questions) from the overview's source totals (RR-02).
 * `counts.needs_you` counts every attention item, offline workers and failed results
 * included, so it is not a decision count. Null when no decision source reports a total.
 */
export declare function decisionTotal(sources: SourceObservation[]): TotalView | null;
export declare function adaptOverview(input: unknown): OverviewView;
export {};
