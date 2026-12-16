type Props = {
    status: "pending" | "error";
    error: unknown;
    /** What is being loaded, in lower case: "tasks", "this task". */
    label: string;
    onRetry(): void;
    /**
     * What the read addresses. An `item` (one decision, result, task, session…)
     * that is refused, missing or malformed gets the neutral not-found view
     * without leaking whether it exists (0002 §3). Defaults to `item` when the
     * label starts with "this ".
     */
    subject?: "item" | "collection";
    /** Distinguishes several retry buttons on one page: "Try again" plus this hidden suffix, e.g. "playbook runs". */
    retryLabel?: string;
};
export declare const NOT_FOUND_TEXT = "This item does not exist or is not available to you.";
/**
 * Loading and failure presentation for a read. Neither state may resemble
 * an empty successful result (docs/specs/0002 §10).
 */
export declare function QueryStatus({ status, error, label, onRetry, subject, retryLabel }: Props): import("react").JSX.Element;
export {};
