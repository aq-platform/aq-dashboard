import { useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { MessageCircleQuestion, MessageSquare } from "lucide-react";
import { answerResult, questionFailure, type Outcome } from "./questionAnswerState";
import { ApiError } from "../../api/client";
import { isQuestionExpired, MAX_ANSWER_BYTES, QUESTIONS_ANSWER, type QuestionOption, type QuestionSummary } from "../../api/adapters/questions";
import type { CapabilityState } from "../../api/adapters/bootstrap";
import { useDecisionClock, useDecisionTask, expiresLabel, useRefusedRefresh } from "./decisionHooks";
import { useSession } from "../../app/session";
import { useProjects } from "../../app/useProjects";
import { Icon } from "../../components/icons";
import { ActionButton, Panel } from "../../components/layout/Workspace";
import { formatAge, formatUntil } from "../../components/time/relative";
import { actionRequest, type FrozenAction } from "../actions/actionClient";
import { CopyValue, ShortId, shortId } from "./DecisionContext";
import { freezeQuestionAnswer, freezeQuestionChoice } from "./questionAnswer";
import contextStyles from "./DecisionContext.module.css";
import styles from "./QuestionDetail.module.css";

const EXPIRED_REASON = "This question expired before it was answered, so it can no longer be answered here.";
const DELIVERY: Record<string, string> = {
  supervisor_inbox: "Delivered to the supervisor’s inbox.",
  wait: "Delivered to the waiting agent.",
  task_mail: "The asking attempt had ended, so the answer was queued as task mail for its continuation.",
};

/** The answering capability: the action boundary first, then the kind's own grant. */
export function useAnswerCapability(): CapabilityState {
  const { bootstrap } = useSession();
  const actions = bootstrap.capability("dashboard.actions");
  return actions.enabled ? bootstrap.capability(QUESTIONS_ANSWER) : actions;
}

function useTask(q: QuestionSummary) {
  const projects = useProjects();
  const task = useDecisionTask(q);
  return {
    title: q.taskTitle ?? task.data?.data.title,
    project: projects.data?.view.find(p => p.id === q.projectId)?.label ?? task.data?.project.name,
    work: { pathname: `/work/${q.taskId}`, search: new URLSearchParams({ scope: `project:${q.projectId}` }).toString() },
  };
}

function questionStatus(q: QuestionSummary, now: string | null) {
  const expired = now !== null && isQuestionExpired(q, Date.parse(now));
  const until = now && q.state === "pending" && !expired ? expiresLabel(now, q.expires) : null;
  const stateLabel = q.state !== "pending" ? "Answered" : expired ? "Expired" : "Awaiting your answer";
  return { expired, until, stateLabel };
}

/** Middle column for an agent question: the exact question, its task and expiry, any recorded answer and (as children) the answer form. */
export function QuestionPanel({ question: q, serverTime, updatedAt, children }: { question: QuestionSummary; serverTime: number; updatedAt: number; children?: ReactNode }) {
  const headingId = useId();
  const task = useTask(q);
  const now = useDecisionClock(serverTime, updatedAt);
  const { expired, until, stateLabel } = questionStatus(q, now);
  return <section className={styles.panel} aria-labelledby={headingId} data-question="">
    <header className={styles.header}>
      <p className={styles.kicker}><Icon icon={MessageCircleQuestion} size={18} />{q.supervisor ? "Supervisor" : "Agent question"}</p>
      <h2 id={headingId} className={styles.title}>{task.title ?? (q.taskId ? `Task ${shortId(q.taskId)}` : "Supervisor question")}</h2>
      <p className={styles.meta}>{task.project ?? `Project ${shortId(q.projectId)}`}{until && ` · ${until}`}</p>
      <span className={stateLabel === "Awaiting your answer" ? styles.chipAttention : styles.chipNeutral} data-question-expired={expired || undefined}>{stateLabel}</span>
    </header>
    <h3 className={styles.section}>Question</h3>
    <blockquote className={styles.question} data-question-text="">{q.question}</blockquote>
    <RecordedAnswer question={q} />
    {(q.taskId || q.result) && <p className={styles.meta}>
      {q.taskId && <Link className={contextStyles.link} to={task.work}>Open the task in Work</Link>}
      {q.taskId && q.result && " · "}
      {q.result && <Link className={contextStyles.link} to={resultRevisionLink(q)}>Open the linked result revision</Link>}
    </p>}
    {children}
  </section>;
}

/** The exact Results revision the server links this question to. */
export function resultRevisionLink(q: QuestionSummary) {
  const link = q.result!;
  return { pathname: `/results/${link.resultId}/revisions/${link.revision}`, search: new URLSearchParams({ scope: `project:${q.projectId}` }).toString() };
}

/** The recorded answer: the chosen creator-defined choice (by its id) or the legacy free text, with its delivery. */
export function RecordedAnswer({ question: q }: { question: QuestionSummary }) {
  if (q.answer === null) return null;
  const choice = q.options?.find(o => o.id === q.selectedOptionId);
  return <>
    <h3 className={styles.section}>{choice ? "Your choice" : "Your answer"}</h3>
    <blockquote className={styles.answer} data-question-answer="" data-selected-option-id={choice?.id}>{choice ? choice.label : q.answer}</blockquote>
    {choice && <p className={styles.meta} data-question-choice-confirmed="">Confirmed by AQ · choice ID <code>{choice.id}</code></p>}
    {q.delivery && <p className={styles.meta}>{DELIVERY[q.delivery.kind]}</p>}
  </>;
}

const iso = (ms: number) => new Date(ms).toISOString();

function questionTime(now: string | null, q: QuestionSummary) {
  if (!now) return "—";
  if (q.state !== "pending") return formatAge(now, iso(q.answeredAt!));
  return isQuestionExpired(q, Date.parse(now)) ? "Expired" : formatUntil(now, iso(q.expires));
}

/** Right column for an agent question: project, task, timing and the decision it answers. */
export function QuestionContext({ question: q, serverTime, updatedAt, className }: { question: QuestionSummary; serverTime: number; updatedAt: number; className?: string }) {
  const task = useTask(q);
  const now = useDecisionClock(serverTime, updatedAt);

  return <Panel title="Question context" className={[contextStyles.context, className].filter(Boolean).join(" ")} data-question-context="">
    <dl className={contextStyles.facts}>
      <div><dt>Project</dt><dd>{task.project ? <span className={contextStyles.name}>{task.project}</span> : <ShortId id={q.projectId} label="project id" />}</dd></div>
      {q.taskId && <div><dt>Task</dt><dd><Link className={contextStyles.link} to={task.work} title={q.taskId}>{task.title ?? <code>{shortId(q.taskId)}</code>}</Link>{!task.title && <CopyValue value={q.taskId} label="task id" />}</dd></div>}
      <div><dt>Asked</dt><dd>{now ? formatAge(now, iso(q.askedAt)) : "—"}</dd></div>
      <div><dt>{q.state === "pending" ? "Expires" : "Answered"}</dt><dd>{questionTime(now, q)}</dd></div>
      <div><dt>Decision</dt><dd><ShortId id={q.decisionId} label="decision id" /> · revision {q.revision}</dd></div>
    </dl>
    <h3 className={contextStyles.section}>What happens next</h3>
    <p className={contextStyles.next}>{q.supervisor ? "Your answer goes to the supervisor’s inbox." : "If the agent is still waiting, your answer wakes it once. If its attempt has ended, the answer is queued as task mail for the continuation."}</p>
  </Panel>;
}


function useAnswerFlow({ question: q, serverTime, updatedAt, refreshes, onRefresh, onRecorded }: AnswerProps) {
  const { reportAccessDenied, reportIncompatible } = useSession();
  const capability = useAnswerCapability();
  const [status, setStatus] = useState(""); const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const frozen = useRef<FrozenAction | null>(null);
  const inFlight = useRef(false);
  const now = useDecisionClock(serverTime, updatedAt);
  const expired = now !== null && isQuestionExpired(q, Date.parse(now));
  const reason = !capability.enabled ? capability.reason : expired ? EXPIRED_REASON : null;

  useRefusedRefresh(refreshes, outcome === "refused", () => {
    frozen.current = null; setChosen(null); setOutcome(null);
    setStatus(q.options ? "Question refreshed. Review it, then choose again." : "Question refreshed. Review it, then answer again. Your answer is preserved.");
  });

  function showResult(result: ReturnType<typeof answerResult>) {
    setOutcome(result.outcome);
    setStatus(result.message);
  }

  function showFailure(error: unknown, lookup: boolean) {
    const result = questionFailure(error, lookup);
    if (error instanceof ApiError && result.accessDenied) reportAccessDenied(error);
    if (result.incompatible) reportIncompatible(QUESTIONS_ANSWER);
    showResult(result);
  }

  /** Freezes the request once (`make`), then sends or looks up exactly those bytes. */
  async function send(make: () => FrozenAction, lookup = false) {
    if (inFlight.current || reason) return;
    if (!frozen.current) {
      try { frozen.current = make(); }
      catch (error) { setStatus(error instanceof Error ? error.message : "Review the answer."); return; }
    }
    inFlight.current = true; setBusy(true); setStatus(lookup ? "Checking the answer…" : q.options ? "Recording your choice…" : "Sending answer…");
    try {
      const op = await actionRequest(frozen.current, lookup);
      showResult(answerResult(op.disposition));
      if (op.disposition === "confirmed") onRecorded();
    } catch (error) {
      showFailure(error, lookup);
    } finally { inFlight.current = false; setBusy(false); }
  }

  async function refresh() {
    setBusy(true); setStatus("Refreshing the question…");
    try { await onRefresh(); } finally { setBusy(false); }
  }

  return { status, busy, outcome, reason, chosen, setChosen, frozen: frozen.current, send, refresh };
}

type AnswerProps = {
  question: QuestionSummary; serverTime: number; updatedAt: number;
  /** Count of completed deliberate refreshes of this question. */
  refreshes: number; onRefresh(): Promise<unknown>; onRecorded(): void;
};
type Flow = ReturnType<typeof useAnswerFlow>;

/**
 * Answer bar for one pending question. A question with creator-defined choices shows one
 * button per choice in the creator's order, and one click records that choice; a legacy
 * question keeps the free-text answer. Either answer binds the shown decision revision; a
 * pending or unknown outcome keeps the exact request for a status check or identical
 * retry, and a refusal keeps the draft until a deliberate refresh releases it.
 */
export function QuestionAnswer(props: AnswerProps) {
  const q = props.question;
  const flow = useAnswerFlow(props);
  // Once answered the question panel shows the recorded answer; only a fresh outcome remains here.
  if (q.state !== "pending") return flow.status ? <p role="status" className={styles.bar}>{flow.status}</p> : null;
  return q.options ? <ChoiceAnswer question={q} options={q.options} flow={flow} /> : <TextAnswer question={q} flow={flow} />;
}

function AnswerStatus({ id, flow, warning, children }: { id: string; flow: Flow; warning?: string; children: ReactNode }) {
  return <div className={styles.status}>
    <p id={id} className={styles.meta}>{children}</p>
    {flow.reason && <p className={styles.reason}>{flow.reason}</p>}
    {warning && <p className={styles.reason}>{warning}</p>}
    {flow.status && <p role="status" className={styles.meta}>{flow.status}</p>}
  </div>;
}

function RecoveryButtons({ flow, make, retry }: { flow: Flow; make: () => FrozenAction; retry: string }) {
  const { busy, outcome } = flow;
  if (outcome === "unknown") return <>
    <ActionButton disabled={busy} onClick={() => void flow.send(make, true)}>Check status</ActionButton>
    <ActionButton disabled={busy} onClick={() => void flow.send(make)}>{retry}</ActionButton>
  </>;
  return outcome === "refused" ? <ActionButton disabled={busy} onClick={() => void flow.refresh()}>Refresh question</ActionButton> : null;
}

/** Creator-defined choices as buttons, in the creator's order; one click records that choice. */
function ChoiceAnswer({ question: q, options, flow }: { question: QuestionSummary; options: QuestionOption[]; flow: Flow }) {
  const metaId = useId();
  const locked = flow.busy || flow.frozen !== null;
  const make = () => freezeQuestionChoice(q, flow.chosen ?? "");
  return <section className={styles.bar} aria-label="Your answer" data-question-answer-bar="" data-question-choices="">
    {!flow.reason && <div role="group" aria-label="Choices" aria-describedby={metaId} className={styles.choices}>
      {options.map(o => <ActionButton key={o.id} className={styles.choice} data-option-id={o.id} aria-pressed={flow.chosen === o.id} disabled={locked}
        onClick={() => { flow.setChosen(o.id); void flow.send(() => freezeQuestionChoice(q, o.id)); }}>{o.label}</ActionButton>)}
    </div>}
    <div className={styles.row}>
      <AnswerStatus id={metaId} flow={flow}>One click records your choice for decision {shortId(q.decisionId)} at revision {q.revision}.</AnswerStatus>
      {!flow.reason && <div className={styles.buttons}><RecoveryButtons flow={flow} make={make} retry="Retry same choice" /></div>}
    </div>
  </section>;
}

/** The legacy free-text answer for a question without creator-defined choices. */
function TextAnswer({ question: q, flow }: { question: QuestionSummary; flow: Flow }) {
  const [text, setText] = useState("");
  const fieldId = useId(), metaId = useId();
  const locked = flow.busy || flow.frozen !== null;
  const tooLong = new TextEncoder().encode(text.trim()).length > MAX_ANSWER_BYTES;
  const make = () => freezeQuestionAnswer(q, text);
  return <section className={styles.bar} aria-label="Your answer" data-question-answer-bar="">
    {!flow.reason && <div className={styles.field}>
      <Icon icon={MessageSquare} size={20} className={styles.fieldIcon} />
      <textarea id={fieldId} className={styles.input} aria-label="Answer" aria-describedby={metaId} placeholder="Write your answer…" rows={3}
        value={text} disabled={locked} onChange={e => setText(e.target.value)} />
    </div>}
    <div className={styles.row}>
      <AnswerStatus id={metaId} flow={flow} warning={tooLong ? `Shorten the answer to at most ${MAX_ANSWER_BYTES.toLocaleString("en-US")} bytes.` : undefined}>
        Answer applies only to decision {shortId(q.decisionId)} at revision {q.revision}.</AnswerStatus>
      {!flow.reason && <div className={styles.buttons}>
        {!flow.frozen ? <ActionButton className={styles.primary} disabled={flow.busy || !text.trim() || tooLong} onClick={() => void flow.send(make)}>Send answer</ActionButton>
          : <RecoveryButtons flow={flow} make={make} retry="Retry same answer" />}
      </div>}
    </div>
  </section>;
}
