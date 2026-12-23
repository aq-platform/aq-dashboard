import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "../../../api/client";
import { adaptProjectBindings, PROJECT_PAGE_SIZE } from "../../../api/adapters/projectBindings";
import { queryKey } from "../../../api/queryKeys";
import { readSupervisors } from "../../../api/supervisors";
import { PANEL_READ, useSession } from "../../../app/session";
import { GANTT_POLL_MS } from "./ganttData";

const STORAGE_KEY = "aq.dashboard.gantt.expanded";
type Overrides = Record<string, boolean>;

function readOverrides(): Overrides {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([, expanded]) => typeof expanded === "boolean"));
  } catch { return {}; }
}

export function useProjectExpansion(defaults: ReadonlySet<string>) {
  const [overrides, setOverrides] = useState(readOverrides);
  const expanded = (id: string) => overrides[id] ?? defaults.has(id);
  const toggle = (id: string) => {
    const next = { ...overrides, [id]: !expanded(id) };
    setOverrides(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* Keep the toggle usable without storage. */ }
  };
  return { expanded, toggle };
}

/** Only project-level facts are read to decide which tracks may load. */
export function useRunningGanttProjects() {
  const { bootstrap, queryContext } = useSession();
  const supervisors = useQuery({
    queryKey: ["supervisor-controls", queryContext.principalId, queryContext.authorizationRevision],
    enabled: bootstrap.capability("supervisor.history.read").enabled,
    queryFn: ({ signal }) => readSupervisors(signal),
    refetchInterval: GANTT_POLL_MS, retry: false, meta: PANEL_READ,
  });
  const hasRunningSupervisor = Boolean(supervisors.data?.supervisors.some(
    supervisor => Boolean(supervisor.project_id) && supervisor.enabled && supervisor.phase === "running",
  ));
  const bindings = useQuery({
    queryKey: queryKey(queryContext, "gantt-project-controls", {}),
    enabled: bootstrap.capability("projects.read").enabled && hasRunningSupervisor,
    queryFn: async ({ signal }) => {
      const items = [];
      let after: string | null = null;
      // The owner API retains at most 256 projects.
      for (let page = 0; page < Math.ceil(256 / PROJECT_PAGE_SIZE); page++) {
        const params = new URLSearchParams({ limit: String(PROJECT_PAGE_SIZE) });
        if (after) params.set("after", after);
        const result = adaptProjectBindings(await apiGet(`/api/projects?${params}`, signal), after);
        items.push(...result.items);
        after = result.next;
        if (!after) break;
      }
      return items;
    },
    staleTime: 0,
    refetchInterval: GANTT_POLL_MS, retry: false, meta: PANEL_READ,
  });
  const running = new Set<string>();
  // Do not start a task read before the project controls have settled.
  if (bindings.data) for (const supervisor of supervisors.data?.supervisors ?? []) {
    if (!supervisor.project_id || !supervisor.enabled || supervisor.phase !== "running") continue;
    const binding = bindings.data?.find(project => project.id === supervisor.project_id);
    if (!binding || !binding.enabled || binding.workerPolicy === "disabled") continue;
    running.add(supervisor.project_id);
  }
  return running;
}
