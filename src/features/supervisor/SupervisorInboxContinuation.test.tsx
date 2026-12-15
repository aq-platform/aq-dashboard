import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import inbox from '../../../contracts/live/supervisor-inbox/supervisor-inbox.json';
import continuation from '../../../contracts/live/supervisor-inbox/supervisor-inbox-body.json';
import { SupervisorInboxRow } from './SupervisorInboxRow';

const truncated = inbox.items.find(item => item.body_truncated)!;
function show(item: Record<string, unknown> = truncated) {
  const result = render(<ul><SupervisorInboxRow item={item} conversationId={inbox.conversation_id} /></ul>);
  fireEvent.click(screen.getByRole('button'));
  return result;
}
afterEach(() => vi.unstubAllGlobals());
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

test('published complete bodies and facts render without fetching or inferring read from delivery', () => {
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
  show(inbox.items[3]!);
  const detail = screen.getByRole('region');
  expect(detail).toHaveTextContent(inbox.items[3]!.body.replace(/\s+/g, ' '));
  expect(detail).toHaveTextContent('Owner');
  expect(within(detail).getByRole('list', { name: 'Message attachments' })).toHaveTextContent('plan.md');
  expect(detail).toHaveTextContent('delivered');
  expect(detail).toHaveTextContent('read');
  expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});

test('published truncated body continues through multiple bounded pages, with loading and retry of the same offset', async () => {
  // Dashboard-authored longer-body variant of the published continuation, split into bounded pages.
  const expanded = { ...continuation, body: continuation.body.repeat(3), body_bytes: continuation.offset + new TextEncoder().encode(continuation.body.repeat(3)).length };
  const split = 1024;
  const first = { ...expanded, body: expanded.body.slice(0, split), next_offset: expanded.offset + split };
  const last = { ...expanded, offset: first.next_offset, body: expanded.body.slice(split) };
  let finish!: (response: Response) => void;
  const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json' } }))
    .mockResolvedValueOnce(json(last));
  vi.stubGlobal('fetch', fetcher);
  show({ ...truncated, body_bytes: expanded.body_bytes });
  expect(screen.getByRole('region')).toHaveTextContent('Museum supervisor');
  expect(screen.getByRole('region')).toHaveTextContent('Unread');
  expect(screen.getByRole('region')).toHaveTextContent('delivered');
  expect(screen.getByRole('region')).toHaveTextContent('unacknowledged');
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(screen.getByRole('status')).toHaveTextContent('Loading message body');
  expect(screen.getByRole('button', { name: 'Load more' })).toBeDisabled();
  await act(async () => finish(json(first)));
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Retry the failed page');
  expect(screen.getByRole('region')).toHaveTextContent((truncated.body + first.body).replace(/\s+/g, ' '));
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByRole('region');
  await act(async () => {});
  expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('region')).toHaveTextContent((truncated.body + expanded.body).replace(/\s+/g, ' '));
  const path = `/api/supervisors/${inbox.conversation_id}/inbox/${truncated.message_id}`;
  expect(fetcher.mock.calls.map(call => call[0])).toEqual([`${path}?offset=2048`, `${path}?offset=${first.next_offset}`, `${path}?offset=${first.next_offset}`]);
  expect(fetcher.mock.calls[0]![1]).toMatchObject({ method: 'GET', credentials: 'same-origin' });
});

test('missing published facts are unavailable and delivery never supplies missing read or acknowledgment', () => {
  // Absence variant of a published message, not a server capture.
  show({ ...inbox.items[0], sender: undefined, created_at_ms: undefined, read: undefined, attachments: undefined, thread_id: undefined, acknowledgment: undefined });
  const detail = screen.getByRole('region');
  expect(detail).toHaveTextContent('Sender unavailable');
  expect(detail).toHaveTextContent('Created time unavailable');
  expect(detail).toHaveTextContent('Read state unknown');
  expect(detail).toHaveTextContent('pending');
  expect(within(detail).getAllByText('Unavailable').length).toBeGreaterThanOrEqual(3);
});

test('continuation HTML stays inert and mismatched message pages can be retried', async () => {
  const malicious = '<img src=x onerror="alert(1)">';
  const body = { ...continuation, body: malicious, body_bytes: continuation.offset + new TextEncoder().encode(malicious).length };
  const fetcher = vi.fn().mockResolvedValueOnce(json({ ...body, message_id: inbox.items[0]!.message_id })).mockResolvedValueOnce(json(body));
  vi.stubGlobal('fetch', fetcher);
  const { container } = show({ ...truncated, body_bytes: body.body_bytes });
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await act(async () => {});
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(container.querySelector('img, script, [onerror]')).toBeNull();
});

test('changing supervisors aborts a pending body read and discards its bytes', async () => {
  let finish!: (response: Response) => void;
  const fetcher = vi.fn().mockImplementation(() => new Promise<Response>(resolve => { finish = resolve; }));
  vi.stubGlobal('fetch', fetcher);
  const { rerender } = show();
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  const signal = fetcher.mock.calls[0]![1].signal as AbortSignal;
  rerender(<ul><SupervisorInboxRow item={truncated} conversationId={inbox.items[1]!.thread_id} /></ul>);
  expect(signal.aborted).toBe(true);
  await act(async () => finish(json(continuation)));
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByRole('region')).toHaveTextContent(truncated.body.replace(/\s+/g, ' '));
  expect(screen.getByRole('button', { name: 'Load more' })).toBeEnabled();
});

test.each(inbox.items)('published message facts remain visible for $message_id', item => {
  show(item);
  const detail = screen.getByRole('region');
  expect(detail).toHaveTextContent(item.thread_id);
  expect(detail).toHaveTextContent(item.delivery.state);
  expect(detail).toHaveTextContent(item.acknowledgment.state);
  expect(within(detail).getByText(item.read ? 'Read' : 'Unread')).toBeInTheDocument();
  expect(detail.querySelector('time')).toHaveAttribute('datetime', new Date(item.created_at_ms).toISOString());
  for (const attachment of item.attachments) expect(detail).toHaveTextContent(attachment.name);
  fireEvent.click(within(detail).getByText('Message metadata'));
  expect(detail).toHaveTextContent(item.message_id);
  expect(detail).toHaveTextContent(item.stream);
  if (item.acknowledgment.at_ms !== null) expect(detail).toHaveTextContent(new Date(item.acknowledgment.at_ms).toLocaleString());
});
