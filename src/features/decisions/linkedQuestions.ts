import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "../../api/client";
import { adaptQuestions, QUESTIONS_READ, QUESTIONS_RESULT_LINK, QUESTIONS_ROOT, type QuestionResultLink } from "../../api/adapters/questions";
import { queryKey } from "../../api/queryKeys";
import { useSession } from "../../app/session";

export const QUESTION_RESULT_LINK_KEY = "question-result-link";
const LIMIT = "10";

/**
 * Agent questions the server links to one exact result revision (proposed `result_id` +
 * `result_revision` filter, capability `questions.result_link`). Open and answered questions
 * are both read so a recorded choice stays visible after a refresh. `binding` is false when
 * the server offers questions but no linked read: callers fall back to a link to Decisions.
 */
export function useLinkedQuestions(link: QuestionResultLink, project: string) {
  const { queryContext, bootstrap } = useSession();
  const offered = bootstrap.capability("decisions.read").enabled && bootstrap.capability(QUESTIONS_READ).enabled;
  const binding = offered && bootstrap.capability(QUESTIONS_RESULT_LINK).enabled;
  const read = useQuery({
    queryKey: queryKey(queryContext, QUESTION_RESULT_LINK_KEY, { project, resultId: link.resultId, revision: link.revision }), enabled: binding,
    queryFn: async ({ signal }) => {
      const page = async (state: "open" | "closed") => {
        const params = new URLSearchParams({ state, limit: LIMIT, project_id: project, result_id: link.resultId, result_revision: link.revision });
        return adaptQuestions(await apiGet(`${QUESTIONS_ROOT}?${params}`, signal), state === "open", project, link);
      };
      const [open, closed] = await Promise.all([page("open"), page("closed")]);
      // A question answered between the two reads appears once, as answered.
      const answered = new Set(closed.items.map(q => q.decisionId));
      return { items: [...open.items.filter(q => !answered.has(q.decisionId)), ...closed.items], serverTime: Math.max(open.serverTime, closed.serverTime), more: Boolean(open.cursor || closed.cursor) };
    },
  });
  // Only a successful deliberate refresh releases a refused answer (see useRefusedRefresh).
  const [refreshes, setRefreshes] = useState(0);
  async function refresh() {
    const result = await read.refetch();
    if (!result.isError) setRefreshes(n => n + 1);
    return result;
  }
  return { offered, binding, read, refreshes, refresh };
}
