import { type ReactNode } from "react";
import { type IntelligenceSelection, type ManualFleet } from "./manualFleet";
export { adaptManualFleet, launchProfileKey, manualAgent, selectionOf, validLaunchProfile, type IntelligenceSelection, type LaunchProfile, type ManualAgent, type ManualFleet } from "./manualFleet";
export { capacity, mergeManual } from "./mergeManual";
type Target = {
    node: string;
    project: string;
};
type Launch = Target & {
    id?: string;
    intelligence?: IntelligenceSelection;
};
type Value = {
    fleet: ManualFleet | undefined;
    project: string | null;
    error: unknown;
    launch(request: Launch): Promise<string>;
    stop(id: string): Promise<void>;
    setSlots(node: string, project: string, slots: number): Promise<void>;
};
export declare const useManualAgents: () => Value | null;
export declare function ManualAgentsProvider({ children }: {
    children: ReactNode;
}): import("react").JSX.Element;
