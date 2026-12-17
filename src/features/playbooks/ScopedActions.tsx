import { apiPath } from "../../api/mount";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useSearchParams } from "react-router";
import { apiSend, httpError, isHttpClientError } from "../../api/client";
import { isRecord } from "../../api/adapters/contract";
import { useScope } from "../../app/scope";
import { useProjects } from "../../app/useProjects";
import { ActionButton, Toolbar } from "../../components/layout/Workspace";
import { scopedPlaybooksBase as base, type PlaybookNode } from "./scopedContracts";
import { useRefreshPlaybooks } from "./scopedReads";
import styles from "./ScopedLibrary.module.css";

function Dialog({ title, children, close }: { title: string; children: ReactNode; close(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    if (ref.current?.showModal) ref.current.showModal(); else ref.current?.setAttribute("open", "");
    return () => { previous?.focus(); };
  }, []);
  return createPortal(<dialog ref={ref} className={styles.dialog} aria-labelledby="playbook-action-title" onCancel={event => { event.preventDefault(); close(); }}><h3 id="playbook-action-title">{title}</h3>{children}</dialog>, document.body);
}
export function AddPlaybook() {
  const [scope] = useScope(); const projects = useProjects();
  const [, setSearch] = useSearchParams(); const refresh = useRefreshPlaybooks();
  const [open, setOpen] = useState(false), [pending, setPending] = useState(false);
  const [name, setName] = useState(""), [purpose, setPurpose] = useState("");
  const [project, setProject] = useState(""); const [error, setError] = useState<string | null>(null);
  async function add() {
    setPending(true); setError(null);
    try {
      const node = await apiSend<PlaybookNode>("POST", `${base}/`, { name, purpose, scope: project ? { kind: "project", project_id: project } : { kind: "server" } });
      await refresh(); setOpen(false);
      setSearch(previous => { const next = new URLSearchParams(previous); next.set("playbook", node.id); next.delete("step"); next.set("playbookTab", "description"); if (project) next.set("scope", `project:${project}`); return next; });
    } catch (e) { setError(isHttpClientError(e) ? e.serverMessage ?? "Playbook could not be added." : "Creation could not be confirmed. Reload the library to check before adding again."); }
    finally { setPending(false); }
  }
  return <><ActionButton onClick={() => { setName(""); setPurpose(""); setProject(scope.kind === "project" ? scope.project_id : ""); setError(null); setOpen(true); }}>+ Add playbook</ActionButton>
    {open && <Dialog title="Add playbook" close={() => { if (!pending) setOpen(false); }}><form className={styles.editor} onSubmit={event => { event.preventDefault(); void add(); }}>
      <label htmlFor="new-playbook-name">Name</label><input autoFocus id="new-playbook-name" required value={name} disabled={pending} onChange={event => setName(event.target.value)} />
      <label htmlFor="new-playbook-scope">Scope</label><select id="new-playbook-scope" value={project} disabled={pending} onChange={event => setProject(event.target.value)}><option value="">Server</option>
        {scope.kind === "project" && !projects.data?.view.some(p => p.id === scope.project_id) && <option value={scope.project_id}>{scope.project_id}</option>}
        {projects.data?.view.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
      </select>
      <label htmlFor="new-playbook-purpose">Purpose</label><textarea id="new-playbook-purpose" required value={purpose} disabled={pending} onChange={event => setPurpose(event.target.value)} />
      <Toolbar><ActionButton type="submit" disabled={pending || !name.trim() || !purpose.trim()}>Add playbook</ActionButton><ActionButton disabled={pending} onClick={() => setOpen(false)}>Cancel</ActionButton></Toolbar>
      {error && <p role="alert">{error}</p>}
    </form></Dialog>}
  </>;
}
type Assignment = { project_id: string | null; role: string };
function assignments(error: unknown): Assignment[] | null {
  if (!isHttpClientError(error) || error.status !== 409 || !isRecord(error.body) || error.body.code !== "playbook_assigned" || !Array.isArray(error.body.assigned)) return null;
  return error.body.assigned.filter((a): a is Assignment => isRecord(a) && (a.project_id === null || typeof a.project_id === "string") && typeof a.role === "string");
}
export function DeletePlaybook({ playbook }: { playbook: PlaybookNode }) {
  const [, setSearch] = useSearchParams(); const refresh = useRefreshPlaybooks(); const projects = useProjects();
  const [open, setOpen] = useState(false), [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null); const [assigned, setAssigned] = useState<Assignment[] | null>(null);
  async function remove() {
    setPending(true); setError(null); setAssigned(null);
    try {
      const response = await fetch(apiPath(`${base}/${encodeURIComponent(playbook.id)}?${new URLSearchParams({ expected_revision: String(playbook.revision) })}`), { method: "DELETE", credentials: "same-origin", headers: { Accept: "application/json", "X-AQ-Request": "1" } });
      if (!response.ok) throw httpError(response, await response.json().catch(() => undefined));
      setOpen(false);
      setSearch(previous => { const next = new URLSearchParams(previous); next.delete("playbook"); next.delete("playbookTab"); next.delete("step"); return next; });
      await refresh();
    } catch (e) { setAssigned(assignments(e)); setError(isHttpClientError(e) ? e.status === 409 ? "Playbook could not be deleted. Review its assignments or reload the library if it changed." : e.serverMessage ?? "Playbook could not be deleted." : "Deletion could not be confirmed. Reload the library to check its status."); }
    finally { setPending(false); }
  }
  return <><ActionButton onClick={() => { setError(null); setAssigned(null); setOpen(true); }}>Delete playbook</ActionButton>
    {open && <Dialog title={`Delete ${playbook.name}?`} close={() => { if (!pending) setOpen(false); }}><p>Delete this playbook?</p>
      <Toolbar><ActionButton disabled={pending || assigned !== null} onClick={() => void remove()}>Delete</ActionButton><ActionButton disabled={pending} onClick={() => setOpen(false)}>Cancel</ActionButton></Toolbar>
      {error && <p role="alert">{error}</p>}
      {assigned && <ul aria-label="Playbook assignments">{assigned.map((assignment, index) => {
        const query = new URLSearchParams({ tab: "playbooks", scope: assignment.project_id === null ? "all" : `project:${assignment.project_id}`, role: assignment.role });
        const projectName = projects.data?.view.find(p => p.id === assignment.project_id)?.label ?? assignment.project_id;
        return <li key={index}><Link to={`/settings?${query}`}>{assignment.project_id === null ? "Server default" : projectName} · {assignment.role}</Link></li>;
      })}</ul>}
    </Dialog>}
  </>;
}
