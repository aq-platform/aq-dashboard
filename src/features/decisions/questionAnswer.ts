import { MAX_ANSWER_BYTES, type QuestionSummary } from "../../api/adapters/questions";
import type { FrozenAction } from "../actions/actionClient";

function freeze(q: QuestionSummary, content: { answer: string } | { option_id: string }): FrozenAction {
  const id = crypto.randomUUID();
  const subject = { type: "decision", id: q.decisionId, revision: q.revision };
  const bytes = JSON.stringify({ operation_id: id, kind: "question.answer", subject, expected_versions: { decision: q.revision },
    payload: { operation_id: id, expected_revision: q.revision, ...content } });
  return Object.freeze({ id, bytes, kind: "question.answer", subject: Object.freeze(subject), project: q.projectId });
}

/**
 * G1b `question.answer` (dashboard-actions-1): the owner answers one agent question at
 * its exact decision revision. The subject is the decision at that revision, the
 * single expected version is `decision`, and the strict payload carries only the
 * operation, the expected revision and the answer text.
 */
export function freezeQuestionAnswer(q: QuestionSummary, text: string): FrozenAction {
  if (q.options) throw new Error("Choose one of the offered choices.");
  const answer = text.trim();
  if (!answer) throw new Error("Write an answer before sending.");
  if (new TextEncoder().encode(answer).length > MAX_ANSWER_BYTES) throw new Error("Please shorten the answer before sending.");
  return freeze(q, { answer });
}

/**
 * PROPOSED choice answer (contracts/proposed/question-options.md): the same `question.answer`
 * kind, subject and expected revision, with the creator-defined `option_id` in place of the
 * answer text. No typed answer is needed; the server records the choice and its label.
 */
export function freezeQuestionChoice(q: QuestionSummary, optionId: string): FrozenAction {
  if (!q.options?.some(o => o.id === optionId)) throw new Error("That choice is not offered by this question.");
  return freeze(q, { option_id: optionId });
}
