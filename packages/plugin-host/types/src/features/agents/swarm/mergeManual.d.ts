import type { SwarmView } from "../../../api/adapters/swarm";
import { type ManualFleet } from "./manualFleet";
export declare function capacity(fleet: ManualFleet, node: string, project: string): number;
export declare function mergeManual(view: SwarmView, fleet: ManualFleet | undefined, project: string | null, selected: string | null): SwarmView;
