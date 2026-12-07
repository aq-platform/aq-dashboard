import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import styles from "./Intelligence.module.css";
import { useBlocker } from "react-router";
import { ActionButton } from "../../components/layout/Workspace";

import { useUnsavedWarning } from "./unsavedSettingsWarning";

export type IntelligenceDraft = { id: string; label: string; dirty: boolean; locked: boolean; save(): Promise<boolean>; order?: number };
type DraftContext = {
  register(id: string, read: () => IntelligenceDraft): () => void; notify(): void;
  saving: boolean; dirty: boolean; locked: boolean; message: string | null; saveAll(): Promise<boolean>; dismissMessage(): void;
  hasConfirmedChanges(domain: string): boolean; resolveRevision(domain: string, revision: string): string; confirmRevision(domain: string, from: string, to: string): void;
};
const Context = createContext<DraftContext | null>(null);
export function useIntelligenceDrafts() {
  const context = useContext(Context);
  if (!context) throw new Error("Intelligence draft provider is missing");
  return context;
}
export function useIntelligenceDraft(entry: IntelligenceDraft) {
  const context = useIntelligenceDrafts();
  const latest = useRef(entry); latest.current = entry;
  useEffect(() => context.register(entry.id, () => latest.current), [context.register, entry.id]);
  // Layout effect: publish dirtiness before the edit paints, so the reload guard
  // is armed by the time a user can see (and then leave) the unsaved change.
  useLayoutEffect(() => { context.notify(); }, [context.notify, entry.dirty, entry.locked]);
  return context;
}
function useDraftRevisions() {
  const revisions = useRef(new Map<string, Map<string, string>>());
  const resolveRevision = useCallback((domain: string, revision: string) => {
    const changes = revisions.current.get(domain); let latest = revision; const seen = new Set<string>();
    while (changes?.has(latest) && !seen.has(latest)) { seen.add(latest); latest = changes.get(latest)!; }
    return latest;
  }, []);
  const hasConfirmedChanges = useCallback((domain: string) => revisions.current.has(domain), []);
  const confirmRevision = useCallback((domain: string, from: string, to: string) => {
    if (from === to) return;
    let changes = revisions.current.get(domain); if (!changes) { changes = new Map(); revisions.current.set(domain, changes); }
    changes.set(from, to);
  }, []);
  return { resolveRevision, confirmRevision, hasConfirmedChanges };
}

function draftFlags(entries: Map<string, () => IntelligenceDraft>) {
  const values = [...entries.values()].map(read => read());
  const dirty = values.some(entry => entry.dirty);
  const locked = values.some(entry => entry.dirty && entry.locked);
  return { dirty, locked };
}

export function IntelligenceDraftProvider({ children }: { children: ReactNode }) {
  const entries = useRef(new Map<string, () => IntelligenceDraft>());
  const [version, setVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const dismissMessage = useCallback(() => setMessage(null), []);
  const notify = useCallback(() => setVersion(old => old + 1), []);
  const register = useCallback((id: string, read: () => IntelligenceDraft) => {
    entries.current.set(id, read); notify();
    return () => { if (entries.current.get(id) === read) { entries.current.delete(id); notify(); } };
  }, [notify]);
  const { resolveRevision, confirmRevision, hasConfirmedChanges } = useDraftRevisions();
  const saveAll = useCallback(async () => {
    if (savingRef.current) return false;
    savingRef.current = true; setSaving(true); setMessage(null);
    try {
      const queue = [...entries.current.values()].map(read => read()).sort((a, b) => (a.order ?? 10) - (b.order ?? 10));
      for (const scheduled of queue) {
        const entry = entries.current.get(scheduled.id)?.();
        if (!entry?.dirty) continue;
        const confirmed = !entry.locked && await entry.save();
        flushSync(() => {});
        if (!confirmed) { setMessage(`Could not finish saving ${entry.label}. Your remaining edits are preserved.`); return false; }
      }
      setMessage("Saved."); return true;
    } catch { setMessage("Saving stopped. Your remaining edits are preserved."); return false; }
    finally { savingRef.current = false; setSaving(false); }
  }, []);
  const { dirty, locked } = draftFlags(entries.current);
  const context = useMemo(() => ({ register, notify, saving, dirty, locked, message, saveAll, dismissMessage, resolveRevision, confirmRevision, hasConfirmedChanges }), [register, notify, saving, dirty, locked, message, saveAll, dismissMessage, resolveRevision, confirmRevision, hasConfirmedChanges, version]);
  return <Context.Provider value={context}>{children}<UnsavedSettingsWarning /></Context.Provider>;
}
function UnsavedSettingsWarning() {
  const drafts = useIntelligenceDrafts();
  const unsaved = drafts.dirty;
  const dialog = useRef<HTMLDialogElement>(null);
  const isSettings = (path: string) => path === "/settings" || path.startsWith("/settings/");
  const blocker = useBlocker(({ currentLocation, nextLocation }) => unsaved && isSettings(currentLocation.pathname) && !isSettings(nextLocation.pathname));
  const blocked = blocker.state === "blocked";
  useUnsavedWarning(unsaved, blocked, dialog);
  if (blocker.state !== "blocked") return null;
  return createPortal(<dialog ref={dialog} role="alertdialog" className={styles.unsavedDialog} aria-labelledby="unsaved-intelligence-title" onCancel={event => { event.preventDefault(); blocker.reset(); }}>
    <h3 id="unsaved-intelligence-title">Leave Settings with unsaved changes?</h3>
    <p>Your unsaved Settings changes will be lost.</p>
    <div className={styles.rowActions}>
      <ActionButton autoFocus onClick={() => blocker.reset()}>Stay in Settings</ActionButton>
      <ActionButton disabled={drafts.saving} onClick={() => blocker.proceed()}>Leave without saving</ActionButton>
    </div>
  </dialog>, document.body);
}
