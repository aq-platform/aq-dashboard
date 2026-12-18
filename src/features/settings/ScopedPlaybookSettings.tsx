import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { readPlaybookChoices, readPlaybookSettings, savePlaybookSettings, settingPrefix, type PlaybookChoice, type PlaybookSettings, type SettingValue } from "../../api/scopedPlaybookSettings";
import { queryKey } from "../../api/queryKeys";
import { useSession } from "../../app/session";
import { scopeSearch, useScope } from "../../app/scope";
import { Panel } from "../../components/layout/Workspace";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { useIntelligenceDraft } from "./IntelligenceDrafts";
import styles from "./ScopedPlaybookSettings.module.css";

const ROLES = [
  { role: "routing", label: "Routing playbook", event: "aq.work.route_needed", words: "tasks becoming ready" },
  { role: "delivery", label: "Delivery playbook", event: "aq.work.result_ready", words: "results becoming ready" },
] as const;

function PlaybookForm({ project, books, saved }: { project: string | null; books: PlaybookChoice[]; saved: PlaybookSettings }) {
  const { queryContext } = useSession(); const client = useQueryClient();
  const prefix = settingPrefix(project);
  const [edits, setEdits] = useState<Record<string, { next: SettingValue; revision: string }>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = (key: string, fallback: SettingValue) => Object.hasOwn(edits, key) ? edits[key]!.next : saved.values[key] ?? fallback;
  function edit(key: string, next: SettingValue) {
    setEdits(old => {
      const changed = { ...old };
      if (JSON.stringify(saved.values[key]) === JSON.stringify(next)) delete changed[key];
      else changed[key] = { next, revision: old[key]?.revision ?? saved.revisions[key]! };
      return changed;
    });
  }
  const dirty = Object.keys(edits).length > 0;
  const invalid = project === null && ["supervisor_fix_attempts", "max_run_depth"].some(name => {
    const number = value(`global.playbooks.${name}`, 3);
    return typeof number !== "number" || !Number.isSafeInteger(number) || number < 0;
  });
  useIntelligenceDraft({ id: `scoped-playbooks-${prefix}`, label: "Playbooks", dirty, locked: pending || invalid,
    save: async () => {
      setPending(true); setError(null);
      try {
        const current = await readPlaybookSettings(project);
        if (Object.entries(edits).some(([key, { revision, next }]) => current.revisions[key] !== revision
          && JSON.stringify(current.values[key]) !== JSON.stringify(next))) {
          setError("Playbook settings changed elsewhere. Your edits are preserved."); return false;
        }
        const changes = Object.fromEntries(Object.entries(edits).map(([key, edit]) => [key, edit.next]));
        const result = await savePlaybookSettings(current, changes);
        client.setQueryData(queryKey(queryContext, "scoped-playbook-settings", { project }), result);
        setEdits({}); return true;
      } catch { setError("Some settings may have saved. Your edits are preserved. Save again to check the remaining changes."); return false; }
      finally { setPending(false); }
    },
  });
  const checksKey = `${prefix}.delivery.required_checks`;
  const checks = value(checksKey, null) as string[] | null;
  return <fieldset disabled={pending} className={styles.form}>
    <legend>{project === null ? "Server defaults" : "Project playbooks"}</legend>
    <div className={styles.fields}>{ROLES.map(({ role, label, event, words }) => {
      const key = `${prefix}.playbooks.${role}`;
      const installed = books.find(book => book.id === role);
      const defaultId = project === null ? role : String(saved.values[`global.playbooks.${role}`] ?? role);
      const defaultBook = books.find(book => book.id === defaultId) ?? installed;
      const selected = String(value(key, project === null ? defaultId : ""));
      const chosen = books.find(book => book.id === (selected || defaultId));
      return <div className={styles.field} key={role}>
        <label htmlFor={`${prefix}-${role}`}>{label}</label>
        <select id={`${prefix}-${role}`} value={selected} onChange={e => edit(key, e.target.value)} aria-describedby={`${prefix}-${role}-note`}>
          <option value={project === null ? role : ""}>Default ({(project === null ? installed?.name : defaultBook?.name) ?? defaultId})</option>
          {books.map(book => <option key={book.id} value={book.id}>{book.name}</option>)}
        </select>
        <p id={`${prefix}-${role}-note`} className={styles.meta}>{chosen && !chosen.reacts_to.includes(event) ? `This playbook does not react to ${words}. You can still save this choice.` : ""}</p>
      </div>;
    })}</div>
    {project !== null ? <>
      <div className={styles.field}>
        <label htmlFor={`${prefix}-checks-mode`}>Required checks</label>
        <select id={`${prefix}-checks-mode`} value={checks === null ? "unset" : "list"} onChange={e => edit(checksKey, e.target.value === "unset" ? null : [])}>
          <option value="unset">Not set</option><option value="list">List</option>
        </select>
        <p className={styles.meta}>Not set uses the delivery policy's checks. An empty list explicitly requires no checks. Enter one check name per line.</p>
        {checks !== null && <><label htmlFor={`${prefix}-checks`}>Check names</label><textarea id={`${prefix}-checks`} value={checks.join("\n")} onChange={e => edit(checksKey, e.target.value === "" ? [] : e.target.value.split("\n"))} /></>}
      </div>
      <div>
        <label className={styles.choice}>
          <input type="checkbox" aria-describedby={`${prefix}-versions-note`} checked={value(`${prefix}.delivery.renumber_migrations`, false) === true} onChange={e => edit(`${prefix}.delivery.renumber_migrations`, e.target.checked)} />
          Prepare versions and renumber migrations
        </label>
        <p id={`${prefix}-versions-note`} className={styles.meta}>
          AQ merges the target branch first, then runs that branch’s tools on the host. Enable only for trusted repositories.
          Use a delivery playbook that supports version preparation and add a version check to Required checks.
        </p>
      </div>
    </> : <div className={styles.fields}>{[["supervisor_fix_attempts", "Supervisor fix attempts"], ["max_run_depth", "Maximum run depth"]].map(([name, label]) => <div className={styles.field} key={name}>
      <label htmlFor={`global-${name}`}>{label}</label><input id={`global-${name}`} type="number" min="0" step="1" value={String(value(`global.playbooks.${name}`, 3))} onChange={e => edit(`global.playbooks.${name}`, e.target.value === "" ? "" : Number(e.target.value))} />
    </div>)}</div>}
    {invalid && <p role="alert">Limits must be nonnegative whole numbers.</p>}
    {error && <p role="alert">{error}</p>}
    <Link to={{ pathname: "/playbooks", search: project === null ? "" : scopeSearch({ kind: "project", project_id: project }) }}>Add or edit playbooks</Link>
  </fieldset>;
}

function ScopedForm({ project }: { project: string | null }) {
  const { queryContext } = useSession();
  const settings = useQuery({ queryKey: queryKey(queryContext, "scoped-playbook-settings", { project }), queryFn: ({ signal }) => readPlaybookSettings(project, signal), retry: false });
  const choices = useQuery({ queryKey: queryKey(queryContext, "scoped-playbook-choices", { project }), queryFn: ({ signal }) => readPlaybookChoices(project, signal), retry: false });
  return settings.data && choices.data ? <PlaybookForm project={project} books={choices.data} saved={settings.data} /> : <QueryStatus status={settings.isError || choices.isError ? "error" : "pending"} error={settings.error ?? choices.error} label="playbook settings" onRetry={() => { void settings.refetch(); void choices.refetch(); }} />;
}

export function ScopedPlaybookSettings() {
  const [scope] = useScope(); const project = scope.kind === "project" ? scope.project_id : null;
  const [visited, setVisited] = useState<(string | null)[]>([project]);
  if (!visited.includes(project)) setVisited([...visited, project]);
  return <Panel title="Playbooks" description="Choose playbooks for this project, or select all projects to edit server defaults.">
    {visited.map(id => <div key={id ?? "global"} hidden={id !== project}><ScopedForm project={id} /></div>)}
  </Panel>;
}
