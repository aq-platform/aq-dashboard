import { apiSend } from "./client";
import { isRecord } from "./adapters/contract";

/** Confirm only the exact reminder and revision the user chose. */
export async function dismissAttention(id: string, revision: string) {
  const result = await apiSend<unknown>("POST", `/api/v1/attention/${encodeURIComponent(id)}/dismiss`, { expected_revision: revision });
  return isRecord(result) && result.dismissed === true && result.attention_id === id && result.expected_revision === revision;
}
