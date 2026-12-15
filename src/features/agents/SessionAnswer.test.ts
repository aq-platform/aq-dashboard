import { adaptSessionDetail } from "../../api/adapters/inspection";
import { SERVER_TIME, SESSIONS } from "../../mocks/inspectionData";
import type { TaskComment } from "../work/taskCommentRecords";
import { finalAnswer } from "./SessionAnswer";

const session = adaptSessionDetail(SESSIONS[0]!, SERVER_TIME);
const message = "<b>Literal text</b>\n[clipped: the final message exceeded 16 KiB]";
const comment: TaskComment = {
  task_id: session.task!.id, comment_id: "1", revision: "1", can_edit: false,
  author: { kind: "agent", attempt_id: session.attemptId, session_id: session.id, user_id: null, display_name: null },
  created_at: SERVER_TIME, deleted_at: null, edited_at: null,
  body: "Final message of attempt " + session.attemptId + ":\n\n```text\n" + message + "\n```\n",
};

test("only the visible final task comment written by this session and attempt is an answer", () => {
  expect(finalAnswer(session, [comment])).toBe(message);
  expect(finalAnswer(session, [
    { ...comment, author: { ...comment.author, kind: "owner" } },
    { ...comment, author: { ...comment.author, session_id: "other" } },
    { ...comment, author: { ...comment.author, attempt_id: "other" } },
    { ...comment, task_id: "other" },
    { ...comment, deleted_at: SERVER_TIME },
    { ...comment, body: null },
    { ...comment, body: "Interim update" },
    { ...comment, body: comment.body!.replace(session.attemptId!, "other") },
    { ...comment, body: comment.body!.replace(message, "") },
  ])).toBeNull();
});
