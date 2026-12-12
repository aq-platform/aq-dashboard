import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import { SupervisorsTable } from './SupervisorsPage';
import { SupervisorTabs } from './SupervisorTabs';
import { adaptSupervisors } from '../../api/supervisors';
import list from '../../../contracts/live/supervisors/list.example.json';
import { readSupervisorPane } from '../../api/supervisorPanes';
vi.mock('../../app/session', () => ({ useSession: () => ({ queryContext: { principalId: 'owner', authorizationRevision: '1', contractVersion: '1' } }) }));
vi.mock('../../api/supervisorPanes', () => ({ readSupervisorPane: vi.fn() }));
vi.mock('../agents/InteractiveTerminal', () => ({ InteractiveTerminal: (props: { supervisorId: string; terminalId: string }) => <p>Terminal {props.supervisorId} session {props.terminalId}</p> }));
const fleet = adaptSupervisors(list);
function show(children: React.ReactNode, entry = '/supervisor') {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter></QueryClientProvider>);
}
test('published supervisor list supplies all new columns and routes global and project Chat', () => {
  show(<SupervisorsTable supervisors={fleet.supervisors} />);
  for (const name of ['Phase', 'Running since', 'Restarts', 'Unread', 'Open findings', 'Last command']) expect(screen.getByRole('columnheader', { name })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Global supervisor' })).toHaveAttribute('href', '/supervisor?supervisor=global');
  expect(screen.getByRole('link', { name: 'Archive' }).getAttribute('href')).toContain('supervisor=project%3A');
  expect(screen.getByText('supervisor.inspect')).toBeInTheDocument();
  expect(screen.getByText('running')).toBeInTheDocument();
});
test('older servers show missing observations as unknown, while zero counts remain zero', () => {
  const current = fleet.supervisors[1]!;
  show(<SupervisorsTable supervisors={[current, { ...fleet.supervisors[0]!, running_since_ms: undefined, restarts: undefined, unread_count: undefined, open_findings: undefined, last_command: undefined }]} />);
  const rows = screen.getAllByRole('row');
  expect(within(rows[1]!).getAllByText('0')).toHaveLength(3);
  expect(within(rows[2]!).getAllByText('—')).toHaveLength(5);
});
test.each(fleet.supervisors)('$label tabs select supervisor APIs and Chat keeps its composer mounted', async selected => {
  vi.mocked(readSupervisorPane).mockImplementation(async (_id, pane, _signal, cursor) => ({ items: [{ id: 'record', body: `${pane} ${cursor ?? 'first'} record` }], next_cursor: cursor ? null : 'next' }));
  show(<SupervisorTabs selected={selected} full><textarea aria-label="Owner chat" defaultValue="Retained draft" /></SupervisorTabs>);
  expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Chat', 'Inbox', 'Terminal', 'Notes']);
  for (const pane of ['Inbox', 'Notes']) {
    fireEvent.click(screen.getByRole('tab', { name: pane }));
    expect(await screen.findByText(`${pane.toLowerCase()} first record`)).toBeInTheDocument();
    expect(readSupervisorPane).toHaveBeenCalledWith(selected.id, pane.toLowerCase(), expect.any(AbortSignal), undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText(`${pane.toLowerCase()} next record`)).toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole('tab', { name: 'Terminal' }));
  expect(await screen.findByText(`Terminal ${selected.id} session ${selected.session_id}`)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Chat' }));
  expect(screen.getByRole('textbox', { name: 'Owner chat' })).toHaveValue('Retained draft');
});
test('unavailable pane and absent session remain explicit', async () => {
  vi.mocked(readSupervisorPane).mockRejectedValue(new Error('unavailable'));
  show(<SupervisorTabs selected={{ ...fleet.supervisors[0]!, session_id: null }} full><p>Chat</p></SupervisorTabs>);
  fireEvent.click(screen.getByRole('tab', { name: 'Terminal' }));
  expect(screen.getByText('No live supervisor session.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Inbox' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Inbox unavailable.'));
});

<<<<<<< HEAD
test.each(fleet.supervisors)('$label old Actions link opens Chat without fetching a pane', selected => {
  vi.mocked(readSupervisorPane).mockClear();
  const scope = selected.project_id ? `project:${selected.project_id}` : 'global';
  show(<SupervisorTabs selected={selected} full><p>Default conversation</p></SupervisorTabs>, `/supervisor?supervisor=${encodeURIComponent(scope)}&tab=actions#supervisor-panel-Actions`);
  expect(screen.getByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tabpanel', { name: 'Chat' })).toHaveTextContent('Default conversation');
  expect(screen.queryByRole('tab', { name: 'Actions' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Actions' })).not.toBeInTheDocument();
  expect(readSupervisorPane).not.toHaveBeenCalled();
});
test('keyboard navigation moves directly between Terminal and Notes', () => {
  show(<SupervisorTabs selected={{ ...fleet.supervisors[0]!, session_id: null }} full><p>Chat</p></SupervisorTabs>);
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Terminal' }), { key: 'ArrowRight' });
  expect(screen.getByRole('tab', { name: 'Notes' })).toHaveFocus();
  expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Notes' }), { key: 'ArrowLeft' });
  expect(screen.getByRole('tab', { name: 'Terminal' })).toHaveFocus();
=======
test.each(fleet.supervisors)('$label notes render markdown from the selected supervisor', async selected => {
  const body = ['# Plan', '', 'Some **bold**, *emphasis* and `inline code` with a [reference](https://example.com/notes).', '',
    '- first', '- second', '', '1. ordered', '2. next', '', '```ts', 'const note = 1;', '```'].join('\n');
  vi.mocked(readSupervisorPane).mockResolvedValue({ items: [{ title: 'Saved note', body }], next_cursor: null });
  show(<SupervisorTabs selected={selected} full><p>Chat</p></SupervisorTabs>);
  fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
  const panel = screen.getByRole('tabpanel', { name: 'Notes' });
  expect(await within(panel).findByRole('heading', { name: 'Plan' })).toBeInTheDocument();
  expect(panel.querySelector('strong')?.textContent).toBe('Saved note');
  expect(within(panel).getByText('bold').tagName).toBe('STRONG');
  expect(within(panel).getByText('emphasis').tagName).toBe('EM');
  expect(within(panel).getByText('inline code').tagName).toBe('CODE');
  expect(panel.querySelector('ul ul')?.children).toHaveLength(2);
  expect(panel.querySelector('ol')?.children).toHaveLength(2);
  expect(panel.querySelector('pre code')?.textContent).toBe('const note = 1;\n');
  expect(within(panel).getByRole('link', { name: 'reference' })).toHaveAttribute('href', 'https://example.com/notes');
  expect(readSupervisorPane).toHaveBeenCalledWith(selected.id, 'notes', expect.any(AbortSignal), undefined);
});

test('notes drop raw HTML, images and unsafe link schemes', async () => {
  const body = ['<script>window.__notesExecuted = true</script>', '<img src=x onerror="window.__notesExecuted = true">',
    '<iframe src="https://example.com"></iframe>', '', '<b onclick="window.__notesExecuted = true">raw</b>', '',
    '[script](javascript:alert%281%29) [data](data:text/html,hello) [vb](vbscript:msgbox%281%29)',
    '[mixed](JaVaScRiPt:alert%281%29) [encoded](javascript&#58;alert%281%29)',
    '![remote](https://example.com/image.png)', '', '[safe](https://example.com)'].join('\n');
  vi.mocked(readSupervisorPane).mockResolvedValue({ items: [{ content: body }], next_cursor: null });
  show(<SupervisorTabs selected={fleet.supervisors[0]} full><p>Chat</p></SupervisorTabs>);
  fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
  const safe = await screen.findByRole('link', { name: 'safe' });
  const panel = screen.getByRole('tabpanel', { name: 'Notes' });
  expect(panel.querySelector('script, img, iframe, b, [onclick], [onerror]')).toBeNull();
  for (const name of ['script', 'data', 'vb', 'mixed', 'encoded']) {
    expect(within(panel).getByText(name).closest('a')).toHaveAttribute('href', '');
  }
  expect(safe).toHaveAttribute('rel', 'noopener noreferrer');
  expect(safe).toHaveAttribute('href', 'https://example.com');
  expect((window as unknown as Record<string, unknown>).__notesExecuted).toBeUndefined();
});

test('long notes retain all content in the focusable notes pane', async () => {
  const body = Array.from({ length: 150 }, (_, index) => `Paragraph ${index}: ${'long text '.repeat(20)}`).join('\n\n');
  vi.mocked(readSupervisorPane).mockResolvedValue({ items: [{ text: body }], next_cursor: null });
  show(<SupervisorTabs selected={fleet.supervisors[0]} full><p>Chat</p></SupervisorTabs>);
  fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
  const panel = screen.getByRole('tabpanel', { name: 'Notes' });
  expect(await within(panel).findByText(/^Paragraph 149:/)).toBeInTheDocument();
  expect(panel.querySelectorAll('li p')).toHaveLength(150);
  expect(panel).toHaveAttribute('tabindex', '0');
});

test('empty notes and unavailable notes retain their existing states', async () => {
  vi.mocked(readSupervisorPane).mockResolvedValue({ items: [], next_cursor: null });
  const app = show(<SupervisorTabs selected={fleet.supervisors[0]} full><p>Chat</p></SupervisorTabs>);
  fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
  expect(await screen.findByText('No notes.')).toBeInTheDocument();
  app.unmount();
  vi.mocked(readSupervisorPane).mockRejectedValue(new Error('unavailable'));
  const failed = show(<SupervisorTabs selected={fleet.supervisors[0]} full><p>Chat</p></SupervisorTabs>);
  fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Notes unavailable.');
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  failed.unmount();
  show(<SupervisorTabs full><p>Chat</p></SupervisorTabs>);
  fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
  expect(screen.getByText('Supervisor unavailable.')).toBeInTheDocument();
>>>>>>> refs/remotes/central/main
});
