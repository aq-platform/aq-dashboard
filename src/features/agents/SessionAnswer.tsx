import { useRef, useState } from "react";
import { validGraphId } from "../../api/adapters/humanGraph";
import type { SessionDetailView } from "../../api/adapters/inspection";
import { useScope } from "../../app/scope";
import { ActionButton } from "../../components/layout/Workspace";
import { useTaskComments, type TaskComment } from "../work/taskCommentRecords";
import { isAntigravity, observedEnded } from "./labels";
import type { SessionWorkspace } from "./SessionPage";
import { SessionDrawer } from "./SessionWorkspaceControls";
import styles from "./Agents.module.css";

// aq_handoff_note::final_message posts a bounded plain-text task comment.
// Require the server's author identities as well as the worker's envelope.
export function finalAnswer(s: SessionDetailView, comments: TaskComment[]) {
  const prefix = `Final message of attempt ${s.attemptId}:\n\n\`\`\`text\n`;
  const suffix = "\n```";
  for (const { author, body, task_id, deleted_at } of comments) {
    if (!body || deleted_at || task_id !== s.task?.id || author.kind !== "agent" ||
        author.attempt_id !== s.attemptId || author.session_id !== s.id) continue;
    const text = body.trimEnd();
    if (!text.startsWith(prefix) || !text.endsWith(suffix)) continue;
    const answer = text.slice(prefix.length, -suffix.length);
    if (answer.trim()) return answer;
  }
  return null;
}

export function SessionAnswer({ model: { s, query, bootstrap } }: { model: SessionWorkspace }) {
  const [scope] = useScope();
  if (!isAntigravity(s.ranWith?.harness ?? s.profile.harness) || query.isError ||
      !(s.lifecycle?.stoppedAt || observedEnded(s.observation.state)) ||
      !validGraphId(s.attemptId) || !validGraphId(s.id) || !s.task ||
      (scope.kind === "project" && scope.project_id !== s.project.id) ||
      !["tasks.read", "human.graph.read", "tasks.comments.read"].every(name => bootstrap.capability(name).enabled)) return null;
  return <AnswerButton key={s.id} session={s} task={s.task.id} />;
}

function AnswerButton({ session, task }: { session: SessionDetailView; task: string }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const comments = useTaskComments(session.project.id, task, true);
  if (comments.isError || (comments.isFetching && !comments.isFetchedAfterMount) || !comments.data) return null;
  const answer = finalAnswer(session, comments.data.pages.flatMap(page => page.data.items));
  if (!answer) return null;
  return <>
    <ActionButton className={styles.answer} aria-haspopup="dialog"
      onClick={event => { opener.current = event.currentTarget; setOpen(true); }}>View answer</ActionButton>
    <SessionDrawer id={`session-${session.id}-answer`} title="Agent answer" open={open} wide
      returnFocus={opener} onClose={() => setOpen(false)}>
      <p className={styles.meta}>Task comment · Attempt {session.attemptId?.slice(0, 8)}</p>
      <p className={styles.answerText}>{answer}</p>
    </SessionDrawer>
  </>;
}
