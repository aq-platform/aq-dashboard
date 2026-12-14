import { useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, ApiError } from "../../api/client";
import type { AttentionView } from "../../api/adapters/inspection";
import { adaptQuestion, isQuestionExpired, MAX_ANSWER_BYTES, QUESTIONS_ANSWER, QUESTIONS_READ, QUESTIONS_ROOT, type QuestionSummary } from "../../api/adapters/questions";
import { queryKey } from "../../api/queryKeys";
import { useSession } from "../../app/session";
import { ActionButton } from "../../components/layout/Workspace";
import { actionRequest, type FrozenAction } from "../actions/actionClient";
import { shortId } from "../decisions/DecisionContext";
import { useAnswerCapability } from "../decisions/QuestionDetail";
import { freezeQuestionAnswer, freezeQuestionChoice } from "../decisions/questionAnswer";
import { answerResult, questionFailure, type Outcome } from "../decisions/questionAnswerState";
import { removeAttentionItem } from "./attentionCache";
import styles from "./Overview.module.css";

/**
 * The decision an attention item of kind `question` refers to. The overview publishes it as the
 * item's subject (`decision`) or its action's subject; anything else is not answerable here.
 */
export function questionDecisionId(item: AttentionView): string | null {
  if (item.kind !== "question") return null;
  if (item.subject.type === "decision") return item.subject.id;
  return item.action?.subject.type === "decision" ? item.action.subject.id : null;
}

/** The existing question read (`question-inbox-1`), shared with the Decisions tab's cache entry. */
export function useAttentionQuestion(id: string | null) {
  const { queryContext, bootstrap } = useSession();
  const offered = bootstrap.capability(QUESTIONS_READ).enabled;
  return useQuery({ queryKey: queryKey(queryContext, "question-detail", { id }), enabled: offered && id !== null,
    queryFn: async ({ signal }) => adaptQuestion(await apiGet(`${QUESTIONS_ROOT}/${encodeURIComponent(id!)}`, signal), id!) });
}

/**
 * Answers one question from Needs you through the existing `question.answer` action, bound to the
 * question's current revision. A confirmed answer removes the item (and lowers the count); a refusal
 * keeps it, shows why and re-reads the question; an unknown outcome keeps the exact request to retry.
 */
function useInlineAnswer(item: AttentionView, q: QuestionSummary, reread: () => unknown) {
  const client = useQueryClient();
  const { queryContext, reportAccessDenied, reportIncompatible } = useSession();
  const [status, setStatus] = useState("");
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const frozen = useRef<FrozenAction | null>(null);

  async function send(make: () => FrozenAction) {
    if (busy) return;
    if (!frozen.current) {
      try { frozen.current = make(); } catch (error) { setStatus(error instanceof Error ? error.message : "Review the answer."); return; }
    }
    setBusy(true); setStatus(q.options ? "Recording your choice…" : "Sending answer…");
    try {
      const op = await actionRequest(frozen.current);
      const result = answerResult(op.disposition);
      settle(result.outcome, result.message);
      if (op.disposition === "confirmed") {
        void client.invalidateQueries({ queryKey: queryKey(queryContext, "question-detail", { id: q.decisionId }) });
        await removeAttentionItem(client, queryContext.principalId, item.id);
      }
    } catch (error) {
      const result = questionFailure(error, false);
      if (error instanceof ApiError && result.accessDenied) reportAccessDenied(error);
      if (result.incompatible) reportIncompatible(QUESTIONS_ANSWER);
      settle(result.outcome, result.message);
    } finally { setBusy(false); }
  }

  function settle(next: Outcome, message: string) {
    setOutcome(next); setStatus(message);
    // A refused answer is not recorded: release it and re-read, so the next answer targets the current revision.
    if (next === "refused") { frozen.current = null; setChosen(null); void reread(); }
  }

  return { status, outcome, busy, chosen, setChosen, locked: busy || frozen.current !== null, send };
}

type Inline = ReturnType<typeof useInlineAnswer>;

/** One choice button per creator-defined choice, in order; the recommended one is marked. */
export function AttentionChoices({ question: q, recommendedOptionId = null, flow }: { question: QuestionSummary; recommendedOptionId?: string | null; flow: Inline }) {
  return <div role="group" aria-label="Choices" className={styles.questionChoices}>
    {q.options!.map(o => {
      const recommended = o.id === recommendedOptionId;
      return <ActionButton key={o.id} className={styles.questionChoice} data-option-id={o.id} data-recommended={recommended || undefined}
        aria-pressed={flow.chosen === o.id} disabled={flow.locked}
        onClick={() => { flow.setChosen(o.id); void flow.send(() => freezeQuestionChoice(q, o.id)); }}>
        {o.label}{recommended && <span className={styles.recommended}> (Recommended)</span>}
      </ActionButton>;
    })}
  </div>;
}

/** The free-text ("Other") answer for a question that offers no choices. */
function OtherAnswer({ question: q, flow }: { question: QuestionSummary; flow: Inline }) {
  const [text, setText] = useState("");
  const fieldId = useId();
  const tooLong = new TextEncoder().encode(text.trim()).length > MAX_ANSWER_BYTES;
  return <div className={styles.questionOther}>
    <label htmlFor={fieldId} className={styles.meta}>Other</label>
    <textarea id={fieldId} className={styles.questionInput} rows={2} placeholder="Write your answer…" value={text}
      disabled={flow.locked} onChange={e => setText(e.target.value)} />
    {tooLong && <p className={styles.meta}>Shorten the answer to at most {MAX_ANSWER_BYTES.toLocaleString("en-US")} bytes.</p>}
    <ActionButton disabled={flow.locked || !text.trim() || tooLong} onClick={() => void flow.send(() => freezeQuestionAnswer(q, text))}>Send answer</ActionButton>
  </div>;
}

function Retry({ flow }: { flow: Inline }) {
  // An unknown outcome resends the exact frozen request; no second answer is created.
  return flow.outcome === "unknown" ? <ActionButton disabled={flow.busy} onClick={() => void flow.send(() => { throw new Error("No answer to retry."); })}>Retry same answer</ActionButton> : null;
}

/** The question body: text, project and task, then the answer controls for a pending, unexpired question. */
export function AttentionQuestionBody({ item, question: q, serverTime, recommendedOptionId = null, reread }: {
  item: AttentionView; question: QuestionSummary; serverTime: number; recommendedOptionId?: string | null; reread(): unknown;
}) {
  const flow = useInlineAnswer(item, q, reread);
  const capability = useAnswerCapability();
  const project = item.project?.id === q.projectId ? item.project.label : `Project ${shortId(q.projectId)}`;
  const task = q.taskTitle ?? (q.taskId ? `Task ${shortId(q.taskId)}` : "Supervisor question");
  const reason = q.state !== "pending" ? "This question was already answered."
    : isQuestionExpired(q, serverTime) ? "This question expired before it was answered."
      : capability.enabled ? null : capability.reason;
  return <div className={styles.questionBody} data-attention-question={q.decisionId}>
    <blockquote className={styles.questionText}>{q.question}</blockquote>
    <p className={styles.meta}>{project} · {task}</p>
    {reason ? <p className={styles.meta}>{reason}</p> : <>
      {q.options ? <AttentionChoices question={q} recommendedOptionId={recommendedOptionId} flow={flow} /> : <OtherAnswer question={q} flow={flow} />}
      <Retry flow={flow} />
    </>}
    {flow.status && <p role={flow.outcome ? "alert" : "status"} className={styles.meta}>{flow.status}</p>}
  </div>;
}

/** Reads the question an attention item names and renders it answerable in place; read failures fall back to the row's link. */
export function AttentionQuestion({ item }: { item: AttentionView }) {
  const id = questionDecisionId(item);
  const read = useAttentionQuestion(id);
  if (id === null || read.isError) return null;
  if (!read.data) return read.isPending && read.fetchStatus !== "idle" ? <p className={`${styles.questionBody} ${styles.meta}`} role="status">Loading the question…</p> : null;
  return <AttentionQuestionBody item={item} question={read.data.item} serverTime={read.data.serverTime} reread={() => read.refetch()} />;
}
