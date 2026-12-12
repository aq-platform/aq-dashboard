import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
const list = JSON.parse(readFileSync('contracts/live/supervisors/list.example.json', 'utf8'));
const discovery = JSON.parse(readFileSync('contracts/live/supervisor-conversation/discovery.example.json', 'utf8'));

async function fixture(page: Page) {
  await page.routeWebSocket('**/api/supervisors/*/terminal/live?*', socket => {
    socket.send(JSON.stringify({ kind: 'ready', server_time_ms: Date.now(), columns: 120, rows: 40 }));
    socket.send(Buffer.from('[Fixture] Supervisor terminal output\r\n'));
  });
  await page.addInitScript(({ list, discovery }) => {
    const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
    const wrap = (inner: typeof fetch): typeof fetch => async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname === '/api/supervisors') return json(list);
      if (url.pathname === '/api/human/conversations/global') return json(discovery);
      if (url.pathname === `/api/human/conversations/${discovery.conversation.id}/messages`) return json({ contract: discovery.contract, conversation: discovery.conversation, runtime: discovery.runtime, direction: 'backward', through_cursor: '0', items: [], has_more: false, next_cursor: null });
      if (/\/api\/supervisors\/[^/]+\/terminal\/connect$/.test(url.pathname)) return json({ generation: 1 });
<<<<<<< HEAD
      if (/\/api\/supervisors\/[^/]+\/(inbox|notes)$/.test(url.pathname)) return json({ items: [{ id: 'fixture-record', subject: '[Fixture] Supervisor observation', body: '[Fixture] A retained record from the selected supervisor.' }] });
=======
      if (/\/api\/supervisors\/[^/]+\/inbox$/.test(url.pathname)) return json({ items: [
        { id: 'fixture-inbox-owner', sender: { kind: 'owner' }, created_at_ms: 1000000, unread: true, subject: '[Fixture] Review rollout', body: '[Fixture] **Full message** with rollout details.', attachments: [{ name: 'rollout.md' }], thread_id: 'fixture-thread', host_delivery: 'queued', agent_receipt: { kind: 'received' } },
        { id: 'fixture-inbox-project', sender: { kind: 'project_supervisor', project_name: 'Archive' }, created_at_ms: 1000000, unread: false, subject: '[Fixture] Project update', body: '[Fixture] Truncated project update.', body_truncated: true },
      ] });
      if (/\/api\/supervisors\/[^/]+\/(inbox|actions|notes)$/.test(url.pathname)) return json({ items: [{ id: 'fixture-record', subject: '[Fixture] Supervisor observation', body: '[Fixture] A retained record from the selected supervisor.' }] });
>>>>>>> refs/remotes/central/main
      const response = await inner(input, init);
      if (url.pathname !== '/api/v1/bootstrap') return response;
      const body = await response.json();
      const caps = ['supervisor.history.read', 'supervisor.conversation', 'dashboard.actions', 'supervisor.message.enqueue'];
      body.data.capabilities = [...body.data.capabilities.filter((c: { name: string }) => !caps.includes(c.name)), ...caps.map(name => ({ name, version: '1', enabled: true }))];
      return json(body);
    };
    let current = wrap(window.fetch.bind(window));
    Object.defineProperty(window, 'fetch', { configurable: true, get: () => current, set: value => { current = wrap(value); } });
  }, { list, discovery });
}
for (const width of [1440, 390, 320]) {
  test(`supervisor columns and tabs at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page);
    await page.goto('/supervisors');
    await expect(page.getByRole('columnheader', { name: 'Open findings' })).toBeVisible();
    await expect(page.getByText('supervisor.inspect')).toBeVisible();
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    await page.screenshot({ path: `/tmp/aq-supervisors-${width}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('link', { name: 'Global supervisor', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'Chat', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'Global supervisor', exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Actions', exact: true })).toHaveCount(0);
    await page.screenshot({ path: `/tmp/aq-supervisor-chat-${width}.png` });
    const composer = page.getByRole('textbox', { name: 'Message the global supervisor' });
    await composer.fill('[Fixture] Retained owner draft');
<<<<<<< HEAD
    for (const tab of ['Inbox', 'Notes']) {
=======
    await page.getByRole('tab', { name: 'Inbox', exact: true }).click();
    const ownerRow = page.getByRole('button', { name: /Owner.*Review rollout/ });
    const projectRow = page.getByRole('button', { name: /Archive supervisor.*Project update/ });
    await expect(ownerRow).toHaveAttribute('aria-expanded', 'false');
    await ownerRow.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: 'Message attachments' })).toHaveText('rollout.md');
    await projectRow.focus();
    await page.keyboard.press('Space');
    await expect(ownerRow).toHaveAttribute('aria-expanded', 'true');
    await expect(projectRow).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'This body is truncated.' })).toBeVisible();
    await page.screenshot({ path: `/tmp/aq-supervisor-inbox-${width}.png` });
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.keyboard.press('Space');
    await expect(projectRow).toHaveAttribute('aria-expanded', 'false');
    for (const tab of ['Actions', 'Notes']) {
>>>>>>> refs/remotes/central/main
      await page.getByRole('tab', { name: tab, exact: true }).click();
      await expect(page.getByText('[Fixture] A retained record from the selected supervisor.')).toBeVisible();
    }
    await page.screenshot({ path: `/tmp/aq-supervisor-notes-${width}.png` });
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('tab', { name: 'Inbox', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Terminal' })).toBeFocused();
    const terminal = page.getByRole('region', { name: 'Supervisor terminal', exact: true });
    await expect(terminal.getByRole('status').filter({ hasText: 'Connected · Read only' })).toBeVisible();
    await expect(terminal).not.toHaveAttribute('data-controlling', 'true');
    // The live output fills the tab's remaining height, rather than collapsing to its minimum.
    const panel = page.getByRole('tabpanel', { name: 'Terminal', exact: true });
    const heading = panel.getByRole('heading');
    await expect.poll(async () => (await terminal.boundingBox())!.height).toBeGreaterThan(
      (await panel.boundingBox())!.height - (await heading.boundingBox())!.height - 4,
    );
    await page.screenshot({ path: `/tmp/aq-supervisor-terminal-${width}.png` });
    await page.getByRole('tab', { name: 'Chat', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Global supervisor', exact: true })).toBeVisible();
    await expect(composer).toHaveValue('[Fixture] Retained owner draft');
  });
}
