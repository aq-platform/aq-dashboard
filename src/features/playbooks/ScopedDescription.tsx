import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useBlocker } from "react-router";
import { apiSend, isHttpClientError } from "../../api/client";
import { ActionButton, Toolbar } from "../../components/layout/Workspace";
import { PlaybookReadStatus } from "./PlaybookReadStatus";
import { capacityBusy } from "./playbookReads";
import { useUnsavedWarning } from "../settings/unsavedSettingsWarning";
import { PlaybookDescription } from "./PlaybookDescription";
import { scopedPlaybooksBase as base, type ScopedPlaybook, type ScopedStep } from "./scopedContracts";
import { useRefreshPlaybooks } from "./scopedReads";
import { useScopedRead } from "./scopedData";
import styles from "./ScopedLibrary.module.css";

type Description = { markdown: string; revision: number };
export function ScopedDescription({ playbook, parentLink, source }: { playbook: ScopedPlaybook; parentLink?: string; source: ScopedStep["source"] }) {
  const id = playbook.parent_id ?? playbook.id;
  const path = `/${encodeURIComponent(id)}/description`;
  const query = useScopedRead<Description>(path);
  const refresh = useRefreshPlaybooks();
  const [edit, setEdit] = useState<Description | null>(null);
  const [saved, setSaved] = useState<Description | null>(null);
  const [askCompile, setAskCompile] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const current = saved ?? query.data;
  const dirty = edit !== null && edit.markdown !== current?.markdown;
  const blocker = useBlocker(dirty || pending);
  const dialog = useRef<HTMLDialogElement>(null);
  useUnsavedWarning(dirty, blocker.state === "blocked", dialog);
  async function save() {
    if (!edit || pending || conflict) return;
    setPending(true); setError(null);
    try {
      const result = await apiSend<{ revision: number }>("PUT", `${base}${path}`, { markdown: edit.markdown, expected_revision: edit.revision });
      setSaved({ markdown: edit.markdown, revision: result.revision }); setEdit(null); setAskCompile(true);
      await refresh();
    } catch (e) {
      setConflict(isHttpClientError(e) && e.status === 409);
      setError(isHttpClientError(e) && e.status === 409 ? "Description changed elsewhere. Your edits are preserved; reload to discard these edits." : "Save could not be confirmed. Your edits are preserved; reload to check the saved description.");
    } finally { setPending(false); }
  }
  async function compile() {
    if (!current || pending) return;
    setPending(true); setError(null);
    try {
      await apiSend("POST", `${base}/${encodeURIComponent(playbook.id)}/compiles`, { expected_revision: current.revision });
      setAskCompile(false); await refresh();
    } catch (e) { setError(isHttpClientError(e) && e.status === 409 ? "Playbook changed elsewhere. Reload the description before compiling." : "Compile could not be confirmed. Reload the playbook to check its status."); }
    finally { setPending(false); }
  }
  async function reload() {
    setPending(true);
    const result = await query.refetch();
    if (result.isSuccess) { setSaved(result.data); setEdit(null); setConflict(false); setError(null); setAskCompile(false); }
    else setError("Could not reload the description. Your edits are preserved.");
    setPending(false);
  }
  return <div className={styles.editor}>
    {parentLink && <p>This child uses its <Link to={parentLink}>parent’s description</Link> (read-only).</p>}
    {!current || query.isError || capacityBusy(query) ? <PlaybookReadStatus failureReason={query.failureReason} status={query.isError ? "error" : "pending"} error={query.error} label="description" onRetry={() => void query.refetch()} /> : <>
      {edit ? <><label htmlFor="playbook-markdown">Description Markdown</label><textarea id="playbook-markdown" value={edit.markdown} disabled={pending} onChange={event => setEdit({ ...edit, markdown: event.target.value })} />
        <Toolbar><ActionButton disabled={pending || conflict || !dirty} onClick={() => void save()}>Save</ActionButton><ActionButton disabled={pending} onClick={() => { setEdit(null); setConflict(false); setError(null); }}>Cancel edit</ActionButton></Toolbar></> : <>
        <PlaybookDescription markdown={current.markdown} source={source} />
        {!parentLink && <ActionButton disabled={pending || askCompile} onClick={() => setEdit({ ...current })}>Edit</ActionButton>}
      </>}
      {askCompile && <section aria-label="Compile saved changes"><p>Compile your changes to this playbook?</p><Toolbar><ActionButton disabled={pending} onClick={() => void compile()}>Compile</ActionButton><ActionButton disabled={pending} onClick={() => setAskCompile(false)}>Not now</ActionButton></Toolbar></section>}
    </>}
    {error && <p role="alert">{error}</p>}
    {error && <ActionButton disabled={pending} onClick={() => void reload()}>Reload description</ActionButton>}
    {blocker.state === "blocked" && createPortal(<dialog ref={dialog} role="alertdialog" className={styles.dialog} aria-labelledby="unsaved-playbook-title" onCancel={event => { event.preventDefault(); blocker.reset(); }}>
      <h3 id="unsaved-playbook-title">Leave with unsaved changes?</h3><p>Your unsaved description changes will be lost.</p><Toolbar><ActionButton autoFocus onClick={() => blocker.reset()}>Stay</ActionButton><ActionButton disabled={pending} onClick={() => blocker.proceed()}>Leave without saving</ActionButton></Toolbar>
    </dialog>, document.body)}
  </div>;
}
