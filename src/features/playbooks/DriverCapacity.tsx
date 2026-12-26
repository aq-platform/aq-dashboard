import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { adaptPlaybookStatus } from "../../api/adapters/playbookStatus";
import { apiGet } from "../../api/client";
import { queryKey } from "../../api/queryKeys";
import { useSession } from "../../app/session";
import { Icon } from "../../components/icons";
import { ActionButton, DetailList, Panel } from "../../components/layout/Workspace";
import { Age, useObservedNow } from "./Age";
import { capacityBusy, capacityBusyMessage, usePlaybookReadRetry } from "./playbookReads";
import styles from "./Playbooks.module.css";

/** Shows the playbook driver's `.capacity` telemetry from `GET /api/playbooks/status`. */
export function DriverCapacity({ fallbackObservedAt }: { fallbackObservedAt?: number }) {
  const { queryContext } = useSession();
  const retry = usePlaybookReadRetry();
  const query = useQuery({
    ...retry,
    queryKey: queryKey(queryContext, "playbook-driver-status", {}),
    queryFn: async ({ signal }) => adaptPlaybookStatus(await apiGet<unknown>("/api/playbooks/status", signal)),
    staleTime: 5000,
    refetchOnWindowFocus: false,
  });
  const anchor = query.data?.observedAt ?? fallbackObservedAt ?? (query.dataUpdatedAt > 0 ? query.dataUpdatedAt : undefined);
  const now = useObservedNow(anchor, query.dataUpdatedAt);
  const busy = capacityBusy(query);
  const capacity = query.data?.capacity;

  return <Panel
    title="Driver capacity"
    className={styles.capacityPanel}
    actions={
      <ActionButton
        className={styles.iconButton}
        aria-label="Refresh driver capacity"
        title="Refresh driver capacity"
        disabled={query.isFetching}
        onClick={() => void query.refetch()}
      >
        <Icon icon={RefreshCw} size={18} />
      </ActionButton>
    }
  >
    {busy ? (
      <p role="status" className={styles.meta}>{capacityBusyMessage(query.failureReason ?? query.error)}</p>
    ) : query.isError ? (
      <p className={styles.meta}>Driver capacity is unavailable.</p>
    ) : !query.data ? (
      <p role="status" className={styles.meta}>Loading driver capacity…</p>
    ) : !capacity ? (
      <p className={styles.meta}>Driver capacity is not reported by this server.</p>
    ) : (
      <DetailList className={styles.capacityFacts}>
        <dt>Last quantum</dt>
        <dd>
          <span className={styles.badge} data-state={capacity.lastQuantumExhausted ? "waiting" : "completed"}>
            {capacity.lastQuantumExhausted ? "Exhausted" : "Available"}
          </span>
        </dd>
        <dt>Exhausted quanta</dt>
        <dd>{capacity.exhaustedQuanta}</dd>
        <dt>Last exhausted</dt>
        <dd>{capacity.lastExhaustedAtMs !== null ? <Age at={capacity.lastExhaustedAtMs} now={now} /> : "Never"}</dd>
        <dt>Last reason</dt>
        <dd>{capacity.lastExhaustedReason ?? "None"}</dd>
      </DetailList>
    )}
  </Panel>;
}
