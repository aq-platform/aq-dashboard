import { type LucideIcon, type LucideProps } from "lucide-react";
import type { AttentionView, ReadinessView } from "../api/adapters/inspection";
import type { DestinationId } from "../app/destinations";
/**
 * Icons are decorative: every one sits beside text that carries the meaning,
 * so they are hidden from assistive technology (docs/specs/0002 §2, §9).
 */
export declare function Icon({ icon: Glyph, size, ...rest }: {
    icon: LucideIcon;
} & LucideProps): import("react").JSX.Element;
export declare const DESTINATION_ICON: Record<DestinationId, LucideIcon>;
export declare const READINESS_ICON: Record<ReadinessView["state"], LucideIcon>;
export declare const ATTENTION_ICON: Record<AttentionView["kind"], LucideIcon>;
export declare const COUNT_ICON: {
    readonly running: LucideIcon;
    readonly ready: LucideIcon;
    readonly needs_you: LucideIcon;
    readonly recovering: LucideIcon;
};
/** Knowledge category icons (reference 07). Unknown categories fall back to a book. */
export declare const KNOWLEDGE_CATEGORY_ICON: Record<string, LucideIcon>;
export declare function knowledgeCategoryIcon(category: string | null): LucideIcon;
/** Playbook run status glyphs (reference 06 Recent runs). Unknown states fall back to a help circle. */
export declare const RUN_STATUS_ICON: Record<string, LucideIcon>;
export declare function runStatusIcon(status: string): LucideIcon;
