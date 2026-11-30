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
function show(children: React.ReactNode) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>);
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
test('all five tabs select supervisor APIs and Chat keeps its composer mounted', async () => {
  vi.mocked(readSupervisorPane).mockImplementation(async (_id, pane, _signal, cursor) => ({ items: [{ id: 'record', body: `${pane} ${cursor ?? 'first'} record` }], next_cursor: cursor ? null : 'next' }));
  const selected = fleet.supervisors[0]!;
  show(<SupervisorTabs selected={selected} full><textarea aria-label="Owner chat" defaultValue="Retained draft" /></SupervisorTabs>);
  expect(screen.getAllByRole('tab')).toHaveLength(5);
  for (const pane of ['Inbox', 'Actions', 'Notes']) {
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
