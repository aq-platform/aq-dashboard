import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, apiSend } from "../../api/client";
import type { AttentionView } from "../../api/adapters/inspection";
import { useSession } from "../../app/session";
import { refreshOverview } from "../decisions/decisionHooks";

async function dismiss(item: AttentionView) {
  const revision = item.subject.revision;
  const result = await apiSend<{ dismissed: boolean; attention_id: string; expected_revision: string }>(
    "POST", `/api/v1/attention/${encodeURIComponent(item.id)}/dismiss`, { expected_revision: revision },
  );
  return result.dismissed === true && result.attention_id === item.id && result.expected_revision === revision;
}

export function useClearAttention(items: AttentionView[]) {
  const { bootstrap, queryContext, reportAccessDenied } = useSession();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const eligible = bootstrap.capability("attention.dismiss").enabled
    ? items.filter(item => item.dismissible && item.subject.revision && item.kind !== "decision")
    : [];

  async function clear(selected: AttentionView[]) {
    if (busy) return;
    setBusy(true);
    setError("");
    // Pin the click's rows and revisions. Polls and project changes must never
    // add another reminder to this batch. Refetch once, including on partial success.
    let confirmed = 0;
    try {
      for (const item of selected) {
        try {
          if (await dismiss(item)) confirmed++;
        } catch (cause) {
          if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) {
            reportAccessDenied(cause);
            break;
          }
          if (!(cause instanceof ApiError && cause.status === 409)) break;
        }
      }
      await refreshOverview(client, queryContext.principalId);
      if (confirmed < selected.length) {
        setError("AQ couldn’t confirm every dismissal. Check the remaining reminders and try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return { eligible, clear, busy, error };
}
