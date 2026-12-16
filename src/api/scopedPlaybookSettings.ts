import { apiGet, apiSend } from "./client";

/** Compile-time opt-in. The default bundle retains the existing Settings page. */
export const scoped_playbooks = import.meta.env.VITE_SCOPED_PLAYBOOKS === "true";

export type PlaybookChoice = {
  id: string; name: string;
  scope: { kind: "server" } | { kind: "project"; project_id: string };
  reacts_to: string[];
};
export type SettingValue = string | boolean | number | string[] | null;
export type PlaybookSettings = { revisions: Record<string, string>; values: Record<string, SettingValue> };
export const PLAYBOOK_SETTINGS_PATH = "/api/v1/settings/value";
export const SCOPED_PLAYBOOKS_PATH = "/api/playbooks/library";
export const settingPrefix = (project: string | null) => project === null ? "global" : `project.${project}`;

type Read = { key: string; revision: string; value: SettingValue };
export async function readPlaybookSettings(project: string | null, signal?: AbortSignal): Promise<PlaybookSettings> {
  const prefix = settingPrefix(project);
  const keys = ["global.playbooks.routing", "global.playbooks.delivery", ...(project === null
    ? ["global.playbooks.supervisor_fix_attempts", "global.playbooks.max_run_depth"]
    : [`${prefix}.playbooks.routing`, `${prefix}.playbooks.delivery`, `${prefix}.delivery.required_checks`, `${prefix}.delivery.renumber_migrations`])];
  const result: PlaybookSettings = { revisions: {}, values: {} };
  await Promise.all(keys.map(async key => {
    const read = await apiGet<Read>(`${PLAYBOOK_SETTINGS_PATH}?${new URLSearchParams({ key })}`, signal);
    if (read.key !== key || typeof read.revision !== "string" || !Object.hasOwn(read, "value")) throw new Error("Invalid playbook setting");
    result.values[key] = read.value;
    result.revisions[key] = read.revision;
  }));
  return result;
}
export async function readPlaybookChoices(project: string | null, signal?: AbortSignal): Promise<PlaybookChoice[]> {
  const search = project === null ? "" : `?${new URLSearchParams({ project_id: project })}`;
  const { items } = await apiGet<{ items: Omit<PlaybookChoice, "reacts_to">[] }>(`${SCOPED_PLAYBOOKS_PATH}/${search}`, signal);
  const visible = items.filter(item => item.scope.kind === "server" || (project !== null && item.scope.project_id === project));
  return Promise.all(visible.map(item => apiGet<PlaybookChoice>(`${SCOPED_PLAYBOOKS_PATH}/${encodeURIComponent(item.id)}`, signal)));
}
// Each key has an independent revision. A fresh read before retrying lets a
// partially successful save skip keys whose writes have already landed.
export async function savePlaybookSettings(current: PlaybookSettings, edits: PlaybookSettings["values"]) {
  const revisions = { ...current.revisions };
  for (const [key, value] of Object.entries(edits)) {
    if (JSON.stringify(current.values[key]) === JSON.stringify(value)) continue;
    const expected_revision = current.revisions[key];
    const receipt = await apiSend<{ key: string; revision: string; previous_revision: string }>("PUT", PLAYBOOK_SETTINGS_PATH,
      { key, value, expected_revision, operation_id: crypto.randomUUID() });
    if (receipt.key !== key || receipt.previous_revision !== expected_revision || typeof receipt.revision !== "string") throw new Error("Invalid settings receipt");
    revisions[key] = receipt.revision;
  }
  return { revisions, values: { ...current.values, ...edits } };
}
