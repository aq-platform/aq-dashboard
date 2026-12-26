import type { ComponentProps } from "react";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { capacityBusyMessage, isPlaybookCapacityBusy } from "./playbookReads";
import styles from "./Playbooks.module.css";

export function PlaybookReadStatus({ failureReason, ...props }: ComponentProps<typeof QueryStatus> & { failureReason?: unknown }) {
  const reason = failureReason ?? props.error;
  return isPlaybookCapacityBusy(reason)
    ? <p role="status" className={styles.meta}>{capacityBusyMessage(reason)}</p>
    : <QueryStatus {...props} />;
}
