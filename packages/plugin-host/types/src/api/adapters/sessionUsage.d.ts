import { type SessionUsage, type UsageBinding } from "../wire/sessionUsage";
export declare function adaptUsageBinding(raw: unknown): UsageBinding;
export declare function sameUsageBinding(a: UsageBinding, b: UsageBinding): boolean;
/** Anchor supplied by the independently authorized session-detail read. */
export declare function adaptSessionUsageAnchor(detail: {
    id: string;
    project: {
        id: string;
    };
    task: {
        id: string;
    } | null;
    attempt_id: string | null;
    session_identity?: unknown;
    observation_binding?: unknown;
}): UsageBinding | null;
/** The independently inspected session binding is mandatory; usage cannot anchor itself. */
export declare function adaptSessionUsage(raw: unknown, expected: UsageBinding): SessionUsage;
