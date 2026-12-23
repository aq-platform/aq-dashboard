import { useId, useState } from "react";
import { QUESTIONS_DISMISS, type QuestionSummary } from "../../api/adapters/questions";
import { ApiError } from "../../api/client";
import { dismissAttention } from "../../api/dismissAttention";
import { useSession } from "../../app/session";
import { ActionButton } from "../../components/layout/Workspace";
import styles from "./QuestionDetail.module.css";

type Props = { dismissed: boolean; question: QuestionSummary; refreshLists(): void; onRefresh(): Promise<unknown> };

export function DismissQuestion({ dismissed, question: q, refreshLists, onRefresh }: Props) {
  const { bootstrap, reportAccessDenied } = useSession();
  const hint = useId();
  const [status, setStatus] = useState<"ready" | "busy" | "dismissed" | "error">("ready");
  const [message, setMessage] = useState("");
  if (!bootstrap.capability(QUESTIONS_DISMISS).enabled) return null;
  if (dismissed || status === "dismissed") return <p className={styles.meta} role="status">Dismissed for you. No answer was sent.</p>;

  async function dismiss() {
    if (status !== "ready") return;
    setStatus("busy");
    try {
      const id = `supervisor_question:${q.decisionId}:${q.projectId}`;
      if (await dismissAttention(id, q.revision)) {
        setStatus("dismissed");
        refreshLists();
        return;
      }
      setMessage("AQ returned a different receipt. Check your inbox before trying again.");
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        reportAccessDenied(error);
      }
      setMessage(error instanceof ApiError && error.status === 409
        ? "This question changed or still needs a decision. Refresh to check it."
        : "AQ couldn’t confirm dismissal. Check your inbox before trying again.");
    }
    setStatus("error");
  }

  return <div className={styles.row}>
    {status === "error" ? <>
      <p role="status" className={`${styles.status} ${styles.meta}`}>{message}</p>
      <ActionButton onClick={async () => { await onRefresh(); refreshLists(); setStatus("ready"); }}>Refresh question</ActionButton>
    </> : <>
      <p id={hint} className={`${styles.status} ${styles.meta}`}>Hide from your inbox and Overview without answering.</p>
      <ActionButton disabled={status === "busy"} aria-describedby={hint} onClick={dismiss}>
        {status === "busy" ? "Dismissing…" : "Dismiss for me"}
      </ActionButton>
    </>}
  </div>;
}
