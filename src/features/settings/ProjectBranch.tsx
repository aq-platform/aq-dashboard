import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "../../app/session";
import { useDraft } from "../../app/useDraft";
import type { ProjectBindingView } from "../../api/adapters/projectBindings";
import { ActionButton } from "../../components/layout/Workspace";
import { changeProjectBranch, currentBranch, isBranchRequest, type BranchRequest, type BranchResult } from "./projectBranch";
import { PROJECT_QUERIES } from "./projectControlRequests";
import styles from "./ProjectBindings.module.css";

export function ProjectBranch({ project: p }: { project: ProjectBindingView }) {
  const { queryContext } = useSession();
  const client = useQueryClient();
  const [pending, setPending] = useDraft<BranchRequest | null>(`project-branch:${p.id}`, null, isBranchRequest);
  const [open, setOpen] = useState(false), [branch, setBranch] = useState("");
  const [busy, setBusy] = useState(false), [result, setResult] = useState<BranchResult | null>(null);
  const dialog = useRef<HTMLDialogElement>(null), opener = useRef<HTMLButtonElement>(null), lock = useRef(false), alive = useRef(true);
  const titleId = useId(), inputId = useId();
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open && dialog.current?.open) { dialog.current.close(); opener.current?.focus(); }
  }, [open]);
  function close() { if (!lock.current) setOpen(false); }
  async function send(request: BranchRequest) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setResult(null);
    try {
      const outcome = await changeProjectBranch(p.id, request);
      if (!alive.current) return;
      setResult(outcome);
      setPending(outcome.kind === "unknown" ? request : null);
      if (outcome.kind === "confirmed") setOpen(false);
      await client.invalidateQueries({ predicate: query => query.queryKey.includes(queryContext.principalId)
        && query.queryKey.some(key => PROJECT_QUERIES.has(String(key))) });
    } finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (pending || !branch.trim() || lock.current) return;
    const request = { operation_id: crypto.randomUUID(), expected_revision: p.revision, branch: branch.trim() };
    setPending(request); void send(request);
  }
  const displayed = currentBranch(p.binding);
  return <div className={styles.control}>
    <dl className={styles.facts}><dt>Branch</dt><dd>{displayed ?? "Not configured"}</dd></dl>
    <ActionButton ref={opener} disabled={busy} onClick={() => { setBranch(pending?.branch ?? displayed ?? ""); setResult(null); setOpen(true); }}>
      {pending ? "Resume branch change" : "Change branch"}
    </ActionButton>
    {result?.kind === "confirmed" && <p role="status">Branch change confirmed: {result.branch}.</p>}
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} onCancel={e => { e.preventDefault(); close(); }}>
      <h2 id={titleId}>Change branch for {p.name}?</h2>
      <p>In-flight or held work from the old branch will not be delivered to the new branch.</p>
      <p>Pause the project and let running or offered attempts and pending deliveries finish before changing branch.</p>
      <form onSubmit={submit}>
        <fieldset className={styles.fields} disabled={busy || !!pending}>
          <label htmlFor={inputId}>New branch</label>
          <input id={inputId} value={branch} onChange={e => setBranch(e.target.value)} autoComplete="off" spellCheck={false} required />
        </fieldset>
        {result?.kind === "refused" && <div role="alert"><ul>{result.reasons.map((reason, i) => <li key={i}>{reason}</li>)}</ul></div>}
        {(result?.kind === "unknown" || pending && !busy) && <p role="alert">The outcome is uncertain. Retry the same operation to confirm it before making another change.</p>}
        {busy && <p role="status">Changing branch…</p>}
        <div className={styles.controls}>
          {pending ? <ActionButton disabled={busy} onClick={() => void send(pending)}>Retry same branch change</ActionButton>
            : <ActionButton type="submit" disabled={busy || !branch.trim()}>Confirm branch change</ActionButton>}
          <ActionButton disabled={busy} onClick={close}>Cancel</ActionButton>
        </div>
      </form>
    </dialog>
  </div>;
}
