import { Link } from 'react-router';
import { useSupervisors } from './SupervisorControls';
import type { SupervisorControl } from '../../api/supervisors';
import styles from './SupervisorViews.module.css';

export const supervisorHref = (s: SupervisorControl) => `/supervisor?supervisor=${encodeURIComponent(s.project_id ? `project:${s.project_id}` : 'global')}`;
function RunningSince({ value }: { value?: number | null }) {
  return value == null || Math.abs(value) > 8640000000000000 ? <>—</> : <time dateTime={new Date(value).toISOString()}>{new Date(value).toLocaleString()}</time>;
}
export function SupervisorsTable({ supervisors }: { supervisors: SupervisorControl[] }) {
  return <div className={styles.tableScroll} role="region" aria-label="Supervisors" tabIndex={0}>
    <table className={styles.table}><thead><tr>
      {['Supervisor', 'Phase', 'Running since', 'Restarts', 'Unread', 'Open findings', 'Last command'].map(label => <th scope="col" key={label}>{label}</th>)}
    </tr></thead><tbody>{supervisors.map(s => <tr key={s.id}>
      <th scope="row"><Link to={supervisorHref(s)}>{s.label}</Link></th>
      <td>{s.phase}</td><td><RunningSince value={s.running_since_ms} /></td>
      <td>{s.restarts ?? '—'}</td><td>{s.unread_count ?? '—'}</td><td>{s.open_findings ?? '—'}</td>
      <td>{s.last_command ? <><span>{s.last_command.command}</span><small> · {s.last_command.decision}</small></> : '—'}</td>
    </tr>)}</tbody></table>
  </div>;
}
export function Component() {
  const fleet = useSupervisors(true);
  return <section className={styles.page}><header><h1>Supervisors</h1><Link to="/supervisor">Owner chat</Link></header>
    {fleet.isPending ? <p role="status">Loading supervisors…</p> : fleet.isError ? <p role="alert">Supervisors unavailable. <button onClick={() => void fleet.refetch()}>Retry</button></p>
      : fleet.data.supervisors.length ? <SupervisorsTable supervisors={fleet.data.supervisors} /> : <p>No supervisors available.</p>}
  </section>;
}
