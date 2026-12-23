import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SupervisorInboxRow } from './SupervisorInboxRow';

const message = {
  subject: 'Review the rollout', body: '**Complete** message\n\nSecond paragraph.',
  sender: { kind: 'owner' }, created_at_ms: 1_000_000, unread: true,
  attachments: [{ name: 'rollout.md' }, { name: 'evidence.png' }],
  thread_id: 'rollout-thread', host_delivery: 'queued', agent_receipt: { kind: 'received' },
};

test('collapsed summary includes sender, timestamp, title and server read state without full body', () => {
  const { container } = render(<ul><SupervisorInboxRow item={message} /></ul>);
  const row = screen.getByRole('button');
  expect(row).toHaveTextContent('Owner');
  expect(row).toHaveTextContent('Review the rollout');
  expect(row).toHaveTextContent('Unread');
  expect(row).toHaveAttribute('aria-expanded', 'false');
  expect(container.querySelector('time')).toHaveAttribute('datetime', new Date(message.created_at_ms).toISOString());
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
  expect(screen.queryByText(/Second paragraph/)).not.toBeInTheDocument();
});

test('click expands full safe markdown, named attachments, thread, delivery and acknowledgment, then collapses', () => {
  render(<ul><SupervisorInboxRow item={message} /></ul>);
  const row = screen.getByRole('button');
  fireEvent.click(row);
  const detail = screen.getByRole('region');
  expect(detail.id).toBe(row.getAttribute('aria-controls'));
  expect(row).toHaveAttribute('aria-expanded', 'true');
  expect(within(detail).getByText('Complete').tagName).toBe('STRONG');
  expect(detail).toHaveTextContent('Second paragraph.');
  expect(within(detail).getByRole('list', { name: 'Message attachments' })).toHaveTextContent('rollout.mdevidence.png');
  for (const fact of ['rollout-thread', 'queued', 'received']) expect(within(detail).getByText(fact)).toBeInTheDocument();
  expect(row).toHaveTextContent('Unread');
  fireEvent.click(row);
  expect(row).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
});

test('Enter and Space toggle focused rows independently and leave focus on the summary', async () => {
  const user = userEvent.setup();
  render(<ul><SupervisorInboxRow item={message} /><SupervisorInboxRow item={{ body: 'Other message', read: true }} /></ul>);
  await user.tab();
  const [first, second] = screen.getAllByRole('button');
  await user.keyboard('{Enter}');
  expect(first).toHaveAttribute('aria-expanded', 'true');
  await user.tab(); // message metadata disclosure
  await user.tab();
  expect(second).toHaveFocus();
  await user.keyboard(' ');
  expect(screen.getAllByRole('region')).toHaveLength(2);
  await user.keyboard(' ');
  expect(second).toHaveAttribute('aria-expanded', 'false');
  expect(first).toHaveAttribute('aria-expanded', 'true');
  expect(second).toHaveFocus();
});

test('available sender variants, read states and bounded whitespace-normalized body preview', () => {
  const { rerender } = render(<ul><SupervisorInboxRow item={{ sender: { kind: 'project_supervisor', project_name: 'Archive' }, body: 'First line\n  second line ' + 'x'.repeat(200), read: true }} /></ul>);
  expect(screen.getByRole('button')).toHaveTextContent('Archive supervisor');
  expect(screen.getByRole('button')).toHaveTextContent('First line second line');
  expect(screen.getByRole('button')).toHaveTextContent('Read');
  expect(screen.queryByText('x'.repeat(200), { exact: false })).not.toBeInTheDocument();
  rerender(<ul><SupervisorInboxRow item={{ sender: { kind: 'system', component: 'Scheduler' }, title: 'Wakeup', unread: false }} /></ul>);
  expect(screen.getByRole('button')).toHaveTextContent('Scheduler');
});

test('missing data remains unavailable, including read state and malformed timestamps', () => {
  render(<ul><SupervisorInboxRow item={{ created_at_ms: Infinity }} /></ul>);
  expect(screen.getByRole('button')).toHaveTextContent('Sender unavailable');
  expect(screen.getByRole('button')).toHaveTextContent('No time');
  expect(screen.getByLabelText('Read state unknown')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByRole('region')).toHaveTextContent('Message body unavailable.');
  expect(within(screen.getByRole('region')).getAllByText('Unavailable')).toHaveLength(13);
});

test('truncated bodies disclose unavailable continuation; a supplied full body renders on expand', () => {
  const { rerender } = render(<ul><SupervisorInboxRow item={{ body: 'Short preview', body_truncated: true }} /></ul>);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByRole('status')).toHaveTextContent('This body is truncated.');
  rerender(<ul><SupervisorInboxRow item={{ body: 'Short preview', body_truncated: true, full_body: 'Complete body with remainder', attachments: [] }} /></ul>);
  expect(screen.getByRole('region')).toHaveTextContent('Complete body with remainder');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(within(screen.getByRole('region')).getByText('None')).toBeInTheDocument();
});

test('untrusted body, title, attachment names and status never inject HTML, images or unsafe links', () => {
  const attack = '<img src=x onerror="alert(1)">';
  const { container } = render(<ul><SupervisorInboxRow item={{
    subject: attack, sender: attack, attachments: [{ name: attack }], delivery_status: attack,
    body: '<script>alert(1)</script>\n\n' + attack + '\n\n[unsafe](javascript:alert) [data](data:text/html,test) ![tracking](https://example.com/track.png) [safe](https://example.com/evidence)',
  }} /></ul>);
  fireEvent.click(screen.getByRole('button'));
  expect(container.querySelector('script, img, [onerror]')).toBeNull();
  for (const link of container.querySelectorAll('a')) expect(link.getAttribute('href') ?? '').not.toMatch(/^(javascript|data):/i);
  expect(screen.getByRole('link', { name: 'safe' })).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.getByRole('list', { name: 'Message attachments' })).toHaveTextContent(attack);
});
