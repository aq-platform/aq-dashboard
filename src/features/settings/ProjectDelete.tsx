import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useSession } from "../../app/session";
import type { ProjectBindingView } from "../../api/adapters/projectBindings";
import { ActionButton } from "../../components/layout/Workspace";
import { deleteProject, PROJECT_DELETE_CAPABILITY, PROJECT_DELETE_REASON_BYTES, projectDeleteRequest, refusalSummary,
  type ProjectDeleteRequest, type ProjectDeleteResult } from "./projectDelete";
import styles from "./ProjectBindings.module.css";

/** Delete is offered only for a stopped (disabled) project, and only when AQ advertises `project.delete@1` to this principal. */
export function canDeleteProject(enabled: boolean, capability: { enabled: boolean }) {
  return capability.enabled && !enabled;
}

type Refused = Extract<ProjectDeleteResult, { kind: "refused" }>;

function Refusal({ result }: { result: Refused }) {
  return <div role="alert">
    <p>{refusalSummary(result)}</p>
    {result.blockers.length > 0 && <>
      {result.message && <p>{result.message}</p>}
      <ul aria-label="Delete blockers">{result.blockers.map((b, i) => <li key={`${b.code}:${i}`}><code>{b.code}</code>{b.detail ? `: ${b.detail}` : ""}</li>)}</ul>
    </>}
  </div>;
}

type Props = { project: ProjectBindingView; onDeleted(id: string): Promise<unknown>; onUncertain(): Promise<unknown> };
export function ProjectDelete({ project: p, onDeleted, onUncertain }: Props) {
  const { bootstrap } = useSession();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<ProjectDeleteRequest | null>(null);
  const [result, setResult] = useState<ProjectDeleteResult | null>(null);
  const dialog = useRef<HTMLDialogElement>(null), opener = useRef<HTMLButtonElement>(null), alive = useRef(true), lock = useRef(false);
  const titleId = useId(), nameId = useId(), reasonId = useId();
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open && dialog.current?.open) { dialog.current.close(); opener.current?.focus(); }
  }, [open]);
  if (!canDeleteProject(p.enabled, bootstrap.capability(PROJECT_DELETE_CAPABILITY))) return null;

  const reasonBytes = new TextEncoder().encode(reason.trim()).length;
  const ready = name === p.name && reasonBytes > 0 && reasonBytes <= PROJECT_DELETE_REASON_BYTES;

  function close() {
    if (lock.current) return;
    setOpen(false); setName(""); setReason(""); setPending(null); setResult(null);
  }

  async function send(request: ProjectDeleteRequest) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setResult(null);
    try {
      const outcome = await deleteProject(request);
      if (!alive.current) return;
      setResult(outcome);
      setPending(outcome.kind === "unknown" ? request : null);
      if (outcome.kind === "deleted") { lock.current = false; setOpen(false); await onDeleted(p.id); return; }
      await onUncertain();
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || pending) return;
    void send(projectDeleteRequest(p.id, p.revision, reason));
  }

  return <>
    <ActionButton ref={opener} className={styles.danger} onClick={() => setOpen(true)}>Delete project</ActionButton>
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} onCancel={e => { e.preventDefault(); close(); }} onClose={() => { if (open) close(); }}>
      <h2 id={titleId}>Delete {p.name}?</h2>
      <p>This removes the project from AQ. <strong>The GitHub repository is not deleted.</strong></p>
      <p className={styles.meta}>AQ refuses while the project has live or held attempts, pending deliveries or open operations.</p>
      <form onSubmit={submit}>
        <fieldset className={styles.fields} disabled={busy || !!pending}>
          <label htmlFor={nameId}>Type the project name <strong>{p.name}</strong> to confirm</label>
          <input id={nameId} value={name} autoComplete="off" spellCheck={false} onChange={e => setName(e.target.value)} />
          <label htmlFor={reasonId}>Reason</label>
          <textarea id={reasonId} value={reason} rows={3} onChange={e => setReason(e.target.value)} />
          {reasonBytes > PROJECT_DELETE_REASON_BYTES && <p className={styles.meta}>Shorten the reason to {PROJECT_DELETE_REASON_BYTES} bytes.</p>}
        </fieldset>
        {result?.kind === "refused" && <Refusal result={result} />}
        {result?.kind === "unknown" && <p role="alert">The outcome is uncertain. The project list was refreshed; retry the same delete or close and check the list.</p>}
        {busy && <p role="status">Deleting project…</p>}
        <div className={styles.controls}>
          {pending
            ? <ActionButton disabled={busy} onClick={() => void send(pending)}>Retry same delete</ActionButton>
            : <ActionButton type="submit" className={styles.danger} disabled={busy || !ready}>Delete</ActionButton>}
          <ActionButton disabled={busy} onClick={close}>Cancel</ActionButton>
        </div>
      </form>
    </dialog>
  </>;
}
