import { vi } from 'vitest';
import body from '../../contracts/live/supervisor-inbox/supervisor-inbox-body.json';
import { readSupervisorInboxBody } from './supervisorInbox';

afterEach(() => vi.unstubAllGlobals());
test.each([
  { offset: body.offset + 1 }, { conversation_id: body.message_id },
  { body_bytes: body.body_bytes + 1 }, { next_offset: body.offset },
  { next_offset: body.body_bytes }, { body: '' }, { api_version: 'other' },
])('refuses mismatched or nonprogressing continuation %j', async patch => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...body, ...patch }), { headers: { 'Content-Type': 'application/json' } })));
  await expect(readSupervisorInboxBody(body.conversation_id, body.message_id, body.offset, body.body_bytes)).rejects.toThrow('Invalid Inbox body');
});
test('UTF-8 offsets use bytes, and follow the server next_offset', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...body, body: 'é', body_bytes: body.offset + 2 }), { headers: { 'Content-Type': 'application/json' } })));
  await expect(readSupervisorInboxBody(body.conversation_id, body.message_id, body.offset, body.offset + 2)).resolves.toMatchObject({ body: 'é', next_offset: null });
});
