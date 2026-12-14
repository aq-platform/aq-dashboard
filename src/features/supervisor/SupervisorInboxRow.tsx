import { useId, useState } from 'react';
import type { SupervisorPaneItem } from '../../api/supervisorPanes';
import { isRecord } from '../../api/adapters/contract';
import { SupervisorMarkdown } from './SupervisorMarkdown';
import styles from './SupervisorInboxRow.module.css';

function text(item: SupervisorPaneItem, ...keys: string[]) {
  for (const key of keys) if (typeof item[key] === 'string' && item[key].trim()) return item[key] as string;
  return undefined;
}
function senderLabel(item: SupervisorPaneItem) {
  const sender = isRecord(item.sender) ? item.sender : isRecord(item.author) ? item.author : item;
  const kind = text(sender, 'kind', 'sender_kind');
  if (kind === 'owner' || kind === 'human') return 'Owner';
  if (kind === 'project_supervisor') return `${text(sender, 'project_name') ?? text(item, 'project_name') ?? 'Project'} supervisor`;
  if (kind === 'system') return text(sender, 'component', 'name') ?? 'System';
  return text(item, 'sender_name', 'sender') ?? 'Sender unavailable';
}
function status(item: SupervisorPaneItem, ...keys: string[]) {
  for (const key of keys) {
    const value = item[key];
    if (typeof value === 'string' && value.trim()) return value;
    if (isRecord(value)) {
      const label = text(value, 'status', 'kind');
      if (label) return label;
    }
  }
  return 'Unavailable';
}

/** Inbox facts remain server observations: opening a row never marks it read or acknowledged. */
export function SupervisorInboxRow({ item }: { item: SupervisorPaneItem }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const body = text(item, 'full_body', 'body', 'content', 'text');
  const preview = (text(item, 'subject', 'title', 'summary') ?? body ?? 'Message details unavailable.').replace(/\s+/g, ' ').slice(0, 160);
  const sender = senderLabel(item);
  const unread = typeof item.unread === 'boolean' ? item.unread : typeof item.read === 'boolean' ? !item.read : undefined;
  const readState = unread === undefined ? 'Read state unknown' : unread ? 'Unread' : 'Read';
  const stamp = item.created_at_ms;
  const date = typeof stamp === 'number' && Number.isSafeInteger(stamp) && Math.abs(stamp) <= 8640000000000000 ? new Date(stamp) : undefined;
  const truncated = item.body_truncated === true && !text(item, 'full_body');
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
      {date && <p><time dateTime={date.toISOString()}>{date.toLocaleString()}</time></p>}
      {body ? <SupervisorMarkdown source={body} /> : <p>Message body unavailable.</p>}
      {truncated && <p role="status">This body is truncated. The server has not provided a full-body retrieval API.</p>}
      <dl>
        <dt>Attachments</dt><dd>{Array.isArray(item.attachments)
          ? item.attachments.length ? <ul aria-label="Message attachments">{item.attachments.map((attachment, index) => <li key={index}>{typeof attachment === 'string' ? attachment : isRecord(attachment) ? text(attachment, 'name', 'filename') ?? 'Name unavailable' : 'Name unavailable'}</li>)}</ul> : 'None'
          : 'Unavailable'}</dd>
        <dt>Thread</dt><dd>{text(item, 'thread_id', 'thread') ?? 'Unavailable'}</dd>
        <dt>Delivery</dt><dd>{status(item, 'delivery_status', 'host_delivery')}</dd>
        <dt>Acknowledgment</dt><dd>{status(item, 'acknowledgment_status', 'agent_receipt')}</dd>
      </dl>
    </>}</div>
  </li>;
}
