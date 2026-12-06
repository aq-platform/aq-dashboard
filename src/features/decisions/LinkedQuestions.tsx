import { useId } from "react";
import { Link } from "react-router";
import { MessageCircleQuestion } from "lucide-react";
import type { QuestionResultLink, QuestionSummary } from "../../api/adapters/questions";
import { Icon } from "../../components/icons";
import { ActionButton } from "../../components/layout/Workspace";
import { refreshOverview } from "./decisionHooks";
import { useLinkedQuestions } from "./linkedQuestions";
import { QuestionAnswer, RecordedAnswer } from "./QuestionDetail";
import { useQueryClient } from "@tanstack/react-query";
import { queryKey } from "../../api/queryKeys";
import { useSession } from "../../app/session";
import contextStyles from "./DecisionContext.module.css";
import styles from "./QuestionDetail.module.css";

const DECISIONS = { pathname: "/decisions", search: "state=open" };

/**
 * The agent questions AQ links to this exact result revision, answered in place: creator-defined
 * choices as buttons, legacy questions as free text. Comments on the result stay available
 * alongside. When the server offers questions but no linked read, or the linked read fails,
 * the existing fallback applies: a link to Decisions.
 */
export function LinkedQuestions({ link, project }: { link: QuestionResultLink; project: string }) {
  const linked = useLinkedQuestions(link, project);
  const { read } = linked;
  if (!linked.offered) return null;
  if (!linked.binding) return <Fallback>This AQ server does not link decisions to result revisions.</Fallback>;
  if (read.isError) return <Fallback retry={() => void read.refetch()}>Decisions for this revision could not be read.</Fallback>;
  if (!read.data) return <p role="status" className={styles.meta}>Checking for decisions on this revision…</p>;
  const { items, serverTime, more } = read.data;
  if (!items.length) return null;
  return <>
    {items.map(q => <LinkedQuestion key={q.decisionId} question={q} serverTime={serverTime} updatedAt={read.dataUpdatedAt}
      refreshes={linked.refreshes} onRefresh={linked.refresh} onRecorded={() => void read.refetch()} />)}
    {more && <p className={styles.meta}>More decisions are linked to this revision. <Link className={contextStyles.link} to={DECISIONS}>Open Decisions</Link></p>}
  </>;
}

function Fallback({ retry, children }: { retry?(): void; children: string }) {
  return <section className={styles.linked} aria-label="Decisions for this revision" data-linked-question-fallback="">
    <p className={styles.meta}>{children} <Link className={contextStyles.link} to={DECISIONS}>Open Decisions</Link></p>
    {retry && <ActionButton onClick={retry}>Try again</ActionButton>}
  </section>;
}

function LinkedQuestion({ question: q, onRecorded, ...props }: {
  question: QuestionSummary; serverTime: number; updatedAt: number; refreshes: number; onRefresh(): Promise<unknown>; onRecorded(): void;
}) {
  const headingId = useId();
  const client = useQueryClient();
  const { queryContext } = useSession();
  const pending = q.state === "pending";
  function recorded() {
    onRecorded();
    void client.invalidateQueries({ queryKey: queryKey(queryContext, "question-inbox", {}).slice(0, 5) });
    void client.invalidateQueries({ queryKey: queryKey(queryContext, "question-detail", { id: q.decisionId }) });
    void refreshOverview(client, queryContext.principalId);
  }
  const open = { pathname: `/decisions/${q.decisionId}`, search: new URLSearchParams({ state: pending ? "open" : "closed", kind: "question" }).toString() };
  return <section className={styles.linked} aria-labelledby={headingId} data-linked-question={q.decisionId}>
    <h3 id={headingId} className={styles.kicker}><Icon icon={MessageCircleQuestion} size={18} />{pending ? "Decision needed on this revision" : "Decision recorded on this revision"}</h3>
    <blockquote className={styles.question} data-question-text="">{q.question}</blockquote>
    <RecordedAnswer question={q} />
    <QuestionAnswer question={q} {...props} onRecorded={recorded} />
    <p className={styles.meta}><Link className={contextStyles.link} to={open}>Open in Decisions</Link></p>
  </section>;
}
