import { useEffect, useId, useRef, useState } from 'react';
import type { SupervisorPaneItem } from '../../api/supervisorPanes';
import { isRecord } from '../../api/adapters/contract';
import { SupervisorMarkdown } from './SupervisorMarkdown';
import { byteOffset, readSupervisorInboxBody } from '../../api/supervisorInbox';
import { supervisorId } from '../../api/adapters/supervisor';
import styles from './SupervisorInboxRow.module.css';

function text(item: SupervisorPaneItem, ...keys: string[]) {
  for (const key of keys) if (typeof item[key] === 'string' && item[key].trim()) return item[key] as string;
  return undefined;
}
function Fact({ label, value }: { label: string; value: string }) {
  return <><dt>{label}</dt><dd>{value}</dd></>;
}
function senderLabel(item: SupervisorPaneItem) {
  const sender = isRecord(item.sender) ? item.sender : isRecord(item.author) ? item.author : item;
  const kind = text(sender, 'kind', 'sender_kind');
  if (kind === 'owner' || kind === 'human') return 'Owner';
  if (kind === 'project_supervisor') return `${text(sender, 'project_name') ?? text(item, 'project_name') ?? 'Project name unavailable'} supervisor`;
  if (kind === 'global_supervisor') return 'Global supervisor';
  if (kind === 'task_session') return `${text(sender, 'project_name') ?? 'Project name unavailable'} task session`;
  if (kind === 'system') return text(sender, 'component', 'name') ?? 'System';
  return text(item, 'sender_name', 'sender') ?? 'Sender unavailable';
}
function status(item: SupervisorPaneItem, ...keys: string[]) {
  for (const key of keys) {
    const value = item[key];
    if (typeof value === 'string' && value.trim()) return value;
    if (isRecord(value)) {
      const label = text(value, 'state', 'status', 'kind');
      if (label) return label;
    }
  }
  return 'Unavailable';
}

/** Inbox facts remain server observations: opening a row never marks it read or acknowledged. */
export function SupervisorInboxRow({ item, conversationId }: { item: SupervisorPaneItem; conversationId?: string }) {
  // Polls may replace the record. Keep expanded bytes only for the same body snapshot and supervisor.
  return <InboxRow key={JSON.stringify([conversationId, item.message_id, item.body, item.body_bytes, item.body_next_offset, item.body_truncated])} item={item} conversationId={conversationId} />;
}
function InboxRow({ item, conversationId }: { item: SupervisorPaneItem; conversationId?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const [remainder, setRemainder] = useState('');
  const [offset, setOffset] = useState(item.body_next_offset);
  const [loading, setLoading] = useState(false);
  const [complete, setComplete] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const inline = typeof item.full_body === 'string' ? item.full_body : typeof item.body === 'string' ? item.body : text(item, 'content', 'text') ?? '';
  const body = inline + remainder;
  async function loadMore() {
    if (request.current || !conversationId || !supervisorId(item.message_id) || !byteOffset(offset) || !byteOffset(item.body_bytes)) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true); setFailed(false);
    try {
      const page = await readSupervisorInboxBody(conversationId, item.message_id, offset, item.body_bytes, controller.signal);
      if (!controller.signal.aborted) { setRemainder(previous => previous + page.body); setOffset(page.next_offset); setComplete(page.next_offset === null); }
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  const preview = (text(item, 'subject', 'title', 'summary') ?? (body || 'Message details unavailable.')).replace(/\s+/g, ' ').slice(0, 160);
  const sender = senderLabel(item);
  const unread = typeof item.unread === 'boolean' ? item.unread : typeof item.read === 'boolean' ? !item.read : undefined;
  const readState = unread === undefined ? 'Read state unknown' : unread ? 'Unread' : 'Read';
  const stamp = item.created_at_ms;
  const date = typeof stamp === 'number' && Number.isSafeInteger(stamp) && Math.abs(stamp) <= 8640000000000000 ? new Date(stamp) : undefined;
  const truncated = item.body_truncated === true && !text(item, 'full_body') && !complete;
  const canContinue = conversationId && supervisorId(conversationId) && supervisorId(item.message_id) && byteOffset(offset) && byteOffset(item.body_bytes) && offset < item.body_bytes && new TextEncoder().encode(body).length === offset;
  return <li className={styles.row}>
    <button className={styles.summary} aria-expanded={open} aria-controls={`${id}-detail`} id={`${id}-summary`} onClick={() => setOpen(!open)}>
      <span aria-hidden="true">{open ? '▾' : '▸'}</span>
      <strong className={styles.sender} title={sender}>{sender}</strong>
      {date ? <time dateTime={date.toISOString()} title={date.toLocaleString()}>{date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time> : <span title="Time unavailable">No time</span>}
      <span className={styles.preview}>{preview}</span>
      <span className={styles.readState} aria-label={readState}>{unread === undefined ? 'Unknown' : readState}</span>
    </button>
    <div hidden={!open} id={`${id}-detail`} role="region" aria-labelledby={`${id}-summary`} className={styles.detail}>{open && <>
      {text(item, 'subject', 'title') && <h3>{text(item, 'subject', 'title')}</h3>}
      {date ? <p><time dateTime={date.toISOString()}>{date.toLocaleString()}</time></p> : <p>Created time unavailable.</p>}
      {body ? <SupervisorMarkdown source={body} /> : <p>Message body unavailable.</p>}
      {truncated && <>
        {loading ? <p role="status">Loading message body…</p> : failed ? <p role="alert">More of this message is unavailable. Retry the failed page.</p> : <p role="status">This body is truncated.{!canContinue && ' Continuation unavailable.'}</p>}
        {canContinue && <button disabled={loading} onClick={() => void loadMore()}>{failed ? 'Retry' : 'Load more'}</button>}
      </>}
      <dl>
        <dt>Sender</dt><dd>{sender}</dd>
        <dt>Read state</dt><dd>{readState}</dd>
        <dt>Attachments</dt><dd>{Array.isArray(item.attachments)
          ? item.attachments.length ? <ul aria-label="Message attachments">{item.attachments.map((attachment, index) => <li key={index}>{typeof attachment === 'string' ? attachment : isRecord(attachment) ? text(attachment, 'name', 'filename') ?? 'Name unavailable' : 'Name unavailable'}</li>)}</ul> : 'None'
          : 'Unavailable'}</dd>
        <dt>Thread</dt><dd>{text(item, 'thread_id', 'thread') ?? 'Unavailable'}</dd>
        <dt>Delivery</dt><dd>{status(item, 'delivery', 'delivery_status', 'host_delivery')}</dd>
        <dt>Acknowledgment</dt><dd>{status(item, 'acknowledgment', 'acknowledgment_status', 'agent_receipt')}</dd>
      </dl>
      <details><summary>Message metadata</summary><dl>
        {[['message_id', 'Message ID'], ['stream', 'Mail stream'], ['body_bytes', 'Body bytes']].map(([key, label]) => <Fact key={key} label={label!} value={typeof item[key!] === 'string' || typeof item[key!] === 'number' ? String(item[key!]) : 'Unavailable'} />)}
        {[['conversation_id', 'Sender conversation'], ['project_id', 'Sender project ID'], ['project_name', 'Sender project'], ['task_id', 'Sender task ID'], ['component', 'System component']].map(([key, label]) => <Fact key={key} label={label!} value={isRecord(item.sender) ? text(item.sender, key!) ?? 'Unavailable' : 'Unavailable'} />)}
        {Array.isArray(item.attachments) && item.attachments.map((attachment, index) => isRecord(attachment) && <Fact key={index} label={`Attachment ${index + 1}`} value={`${text(attachment, 'attachment_id') ?? 'ID unavailable'} · ${text(attachment, 'media_type') ?? 'Type unavailable'} · ${byteOffset(attachment.size_bytes) ? `${attachment.size_bytes} bytes` : 'Size unavailable'}`} />)}
        <dt>Acknowledged at</dt><dd>{isRecord(item.acknowledgment) && typeof item.acknowledgment.at_ms === 'number' && Number.isSafeInteger(item.acknowledgment.at_ms) && item.acknowledgment.at_ms >= 0 && item.acknowledgment.at_ms <= 8640000000000000 ? new Date(item.acknowledgment.at_ms).toLocaleString() : 'Unavailable'}</dd>
      </dl></details>
    </>}</div>
  </li>;
}
