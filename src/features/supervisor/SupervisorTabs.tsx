import { lazy, Suspense, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useSession } from '../../app/session';
import { queryKey } from '../../api/queryKeys';
import { readSupervisorPane, type SupervisorPane, type SupervisorPaneItem } from '../../api/supervisorPanes';
import type { SupervisorControl } from '../../api/supervisors';
import { SupervisorMarkdown } from './SupervisorMarkdown';
import styles from './SupervisorViews.module.css';
import { SupervisorInboxRow } from './SupervisorInboxRow';
const InteractiveTerminal = lazy(async () => ({ default: (await import('../agents/InteractiveTerminal')).InteractiveTerminal }));
const tabs = ['Chat', 'Inbox', 'Terminal', 'Notes'] as const;
type Tab = typeof tabs[number];
function text(item: SupervisorPaneItem, ...keys: string[]) {
  for (const key of keys) if (typeof item[key] === 'string') return item[key] as string;
  return undefined;
}
function PaneItem({ item, pane }: { item: SupervisorPaneItem; pane: SupervisorPane }) {
<<<<<<< HEAD
  const title = text(item, 'subject', 'title');
=======
  if (pane === 'inbox') return <SupervisorInboxRow item={item} />;
  const title = pane === 'actions' ? text(item, 'command', 'kind', 'action') : text(item, 'subject', 'title');
>>>>>>> refs/remotes/central/main
  const body = text(item, 'body', 'content', 'text', 'summary');
  return <li>{title && <strong>{title}</strong>}{body && (pane === 'notes'
    ? <div className={styles.noteBody}><SupervisorMarkdown source={body} /></div>
    : <p>{body}</p>)}
    {text(item, 'decision', 'status') && <p>{text(item, 'decision', 'status')}</p>}
    {typeof item.created_at_ms === 'number' && Number.isSafeInteger(item.created_at_ms) && Math.abs(item.created_at_ms) <= 8640000000000000 && <time dateTime={new Date(item.created_at_ms).toISOString()}>{new Date(item.created_at_ms).toLocaleString()}</time>}
    {!title && !body && <p>Record details unavailable.</p>}
  </li>;
}
function Records({ id, pane }: { id: string; pane: SupervisorPane }) {
  const { queryContext } = useSession();
  const [cursor, setCursor] = useState<string>();
  const page = useQuery({ queryKey: queryKey(queryContext, 'supervisor-pane', { id, pane, cursor }),
    queryFn: ({ signal }) => readSupervisorPane(id, pane, signal, cursor), retry: false, refetchInterval: 5000 });
  return <>{page.isPending ? <p role="status">Loading {pane}…</p> : page.isError ? <p role="alert">{pane[0]!.toUpperCase() + pane.slice(1)} unavailable. <button onClick={() => void page.refetch()}>Retry</button></p>
    : <><ul>{page.data.items.map((item, index) => <PaneItem key={text(item, 'id', 'message_id', 'note_id') ?? index} item={item} pane={pane} />)}</ul>
      {!page.data.items.length && <p>No {pane}.</p>}
      {cursor && <button onClick={() => setCursor(undefined)}>First page</button>}
      {page.data.next_cursor && <button onClick={() => setCursor(page.data.next_cursor!)}>Next page</button>}</>}
  </>;
}
/** Chat remains mounted so tab changes preserve its draft, history and pending send. */
export function SupervisorTabs({ selected, children, full }: { selected?: SupervisorControl; children: ReactNode; full: boolean }) {
  const [tab, setTab] = useState<Tab>('Chat');
  const active = full ? tab : 'Chat';
  return <>
    {full && <nav className={styles.navigation} aria-label="Supervisor workspace"><div className={styles.tabs} role="tablist" aria-label="Supervisor views">
      {tabs.map(name => <button key={name} id={`supervisor-tab-${name}`} role="tab" aria-selected={active === name} aria-controls={`supervisor-panel-${name}`}
        onClick={() => setTab(name)} onKeyDown={event => {
          const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
          const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : direction ? tabs[(tabs.indexOf(name) + direction + tabs.length) % tabs.length] : undefined;
          if (next) { event.preventDefault(); setTab(next); document.getElementById(`supervisor-tab-${next}`)?.focus(); }
        }} tabIndex={active === name ? 0 : -1}>{name}</button>)}
    </div><Link to="/supervisors">Supervisors</Link></nav>}
    <div className={styles.chat} hidden={active !== 'Chat'} role={full ? 'tabpanel' : undefined} id="supervisor-panel-Chat" aria-labelledby={full ? 'supervisor-tab-Chat' : undefined}>{children}</div>
    {full && tabs.filter(name => name !== 'Chat').map(name => <section key={name} hidden={active !== name} className={`${styles.pane} ${name === 'Terminal' ? styles.terminalPane : ''}`} role="tabpanel" id={`supervisor-panel-${name}`} aria-labelledby={`supervisor-tab-${name}`} tabIndex={0}>
      {active === name && <>
      {!selected ? <p>Supervisor unavailable.</p> : <><h2>{selected.label} · {active}</h2>
        {active === 'Terminal' ? selected.session_id ? <Suspense fallback={<p role="status">Loading terminal…</p>}><InteractiveTerminal terminalId={selected.session_id} supervisorId={selected.id} name={selected.label} label="Supervisor terminal" /></Suspense> : <p>No live supervisor session.</p>
          : <Records key={`${selected.id}:${active}`} id={selected.id} pane={active.toLowerCase() as SupervisorPane} />}</>}
      </>}
    </section>)}
  </>;
}
