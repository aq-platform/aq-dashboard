import { apiGet } from './client';
import { ContractError, isRecord } from './adapters/contract';
import { supervisorId } from './adapters/supervisor';

/** supervisor-inbox-1; provenance: contracts/live/supervisor-inbox/source.json. */
export type SupervisorInboxBody = {
  api_version: 'supervisor-inbox-1'; conversation_id: string; message_id: string;
  body_bytes: number; offset: number; body: string; next_offset: number | null;
};
export const byteOffset = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export async function readSupervisorInboxBody(conversation: string, message: string, offset: number, bodyBytes: number, signal?: AbortSignal): Promise<SupervisorInboxBody> {
  if (!supervisorId(conversation) || !supervisorId(message) || !byteOffset(offset) || !byteOffset(bodyBytes) || offset >= bodyBytes) {
    throw new ContractError('Invalid Inbox body request');
  }
  // The server owns the bounded default page size. Never follow a response URL.
  const value = await apiGet<unknown>(`/api/supervisors/${conversation}/inbox/${message}?offset=${offset}`, signal);
  if (!isRecord(value) || value.api_version !== 'supervisor-inbox-1'
    || value.conversation_id !== conversation || value.message_id !== message
    || value.offset !== offset || value.body_bytes !== bodyBytes || typeof value.body !== 'string') {
    throw new ContractError('Invalid Inbox body page');
  }
  const end = offset + new TextEncoder().encode(value.body).length;
  if (end <= offset || end > bodyBytes || (value.next_offset === null ? end !== bodyBytes : value.next_offset !== end || end >= bodyBytes)) {
    throw new ContractError('Invalid Inbox body continuation');
  }
  return value as SupervisorInboxBody;
}

/** Wire types from the pinned server DTO. Missing facts remain optional in pane records for older deployments. */
export type InboxSender =
  | { kind: 'owner' | 'unknown' }
  | { kind: 'global_supervisor'; conversation_id: string }
  | { kind: 'project_supervisor'; conversation_id: string; project_id: string; project_name: string | null }
  | { kind: 'task_session'; project_id: string | null; task_id: string | null; project_name: string | null }
  | { kind: 'system'; component: string };
export type SupervisorInboxMessage = {
  message_id: string; thread_id: string; stream: 'owner' | 'internal'; sender: InboxSender;
  created_at_ms: number; subject: string; body: string; body_bytes: number;
  body_truncated: boolean; body_next_offset: number | null; read: boolean;
  delivery: { state: 'delivered' | 'pending' | 'unknown' };
  acknowledgment: { state: 'unacknowledged' | 'received' | 'read'; at_ms: number | null };
  attachments: { attachment_id: string; name: string; media_type: string; size_bytes: number }[];
};
export type SupervisorInboxPage = {
  api_version: 'supervisor-inbox-1'; conversation_id: string; project_id: string | null;
  items: SupervisorInboxMessage[]; next_cursor: string | null;
};
