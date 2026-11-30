import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { adaptSupervisorPane, readSupervisorPane } from './supervisorPanes';
const id = '00000000-0000-4000-8000-000000000001';
const server = setupServer();
beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
test('pane rollout tolerates named collections, optional pagination, and additional fields', () => {
  expect(adaptSupervisorPane({ supervisor_actions: [{ command: 'supervisor.inspect', decision: 'allow', future: true }] }, 'actions')).toEqual({ items: [{ command: 'supervisor.inspect', decision: 'allow', future: true }], next_cursor: null });
  expect(adaptSupervisorPane({ inbox: [], next_cursor: 'opaque' }, 'inbox').next_cursor).toBe('opaque');
  expect(adaptSupervisorPane({ items: [{ body: 'Note' }] }, 'notes').items).toHaveLength(1);
  for (const value of [{}, { items: [null] }, { items: [], next_cursor: 1 }]) expect(() => adaptSupervisorPane(value, 'inbox')).toThrow();
});
test('pane reads are scoped to the selected supervisor and preserve the cursor', async () => {
  for (const pane of ['inbox', 'actions', 'notes'] as const) {
    server.use(http.get(`/api/supervisors/${id}/${pane}`, ({ request }) => {
      expect(new URL(request.url).searchParams.get('cursor')).toBe('next / page');
      return HttpResponse.json({ items: [{ body: pane }] });
    }));
    expect((await readSupervisorPane(id, pane, undefined, 'next / page')).items).toEqual([{ body: pane }]);
  }
});
