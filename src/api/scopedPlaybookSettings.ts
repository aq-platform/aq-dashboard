import { apiGet, apiSend } from "./client";

/** Compile-time opt-in. The default bundle retains the existing Settings page. */
export const scoped_playbooks = import.meta.env.VITE_SCOPED_PLAYBOOKS === "true";

export type PlaybookChoice = {
  id: string; name: string;
  scope: { kind: "server" } | { kind: "project"; project_id: string };
  reacts_to: string[];
};
export type SettingValue = string | boolean | number | string[] | null;
export type PlaybookSettings = { revision: string; values: Record<string, SettingValue> };
export const PLAYBOOK_SETTINGS_PATH = "/api/settings/scoped-playbooks";
export const SCOPED_PLAYBOOKS_PATH = "/api/playbooks";
export const settingPrefix = (project: string | null) => project === null ? "global" : `project.${project}`;

/** Mock contract for this UI increment; the setting keys are the spec's persisted keys. */
export async function readPlaybookSettings(signal?: AbortSignal) {
  return apiGet<PlaybookSettings>(PLAYBOOK_SETTINGS_PATH, signal);
}
export async function readPlaybookChoices(project: string | null, signal?: AbortSignal): Promise<PlaybookChoice[]> {
  const search = project === null ? "" : `?${new URLSearchParams({ project_id: project })}`;
  const { items } = await apiGet<{ items: Omit<PlaybookChoice, "reacts_to">[] }>(`${SCOPED_PLAYBOOKS_PATH}${search}`, signal);
  const visible = items.filter(item => item.scope.kind === "server" || (project !== null && item.scope.project_id === project));
  return Promise.all(visible.map(item => apiGet<PlaybookChoice>(`${SCOPED_PLAYBOOKS_PATH}/${encodeURIComponent(item.id)}`, signal)));
}
export async function savePlaybookSettings(current: PlaybookSettings, values: PlaybookSettings["values"]) {
  return apiSend<PlaybookSettings>("PUT", PLAYBOOK_SETTINGS_PATH, { expected_revision: current.revision, values });
}
