import { apiGet } from './client';
import { ContractError, isRecord } from './adapters/contract';
import { supervisorId } from './adapters/supervisor';

export type SupervisorPane = 'inbox' | 'actions' | 'notes';
/** Pane records retain server fields; the view displays only named facts. */
export type SupervisorPaneItem = Record<string, unknown>;
export type SupervisorPanePage = { items: SupervisorPaneItem[]; next_cursor: string | null };
export function adaptSupervisorPane(value: unknown, pane: SupervisorPane): SupervisorPanePage {
  if (!isRecord(value)) throw new ContractError('Invalid supervisor pane');
  // Accept the named collection as well as a paged items envelope during the P11 rollout.
  const items = value.items ?? value[pane === 'actions' ? 'supervisor_actions' : pane];
  const cursor = value.next_cursor ?? null;
  if (!Array.isArray(items) || items.length > 1000 || !items.every(isRecord)
    || !(cursor === null || typeof cursor === 'string' && cursor.length <= 4096)) {
    throw new ContractError('Invalid supervisor pane');
  }
  return { items, next_cursor: cursor };
}
export async function readSupervisorPane(id: string, pane: SupervisorPane, signal?: AbortSignal, cursor?: string) {
  if (!supervisorId(id)) throw new ContractError('Invalid supervisor identity');
  const search = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return adaptSupervisorPane(await apiGet(`/api/supervisors/${id}/${pane}${search}`, signal), pane);
}
