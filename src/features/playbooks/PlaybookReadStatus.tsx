import type { ComponentProps } from "react";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { CAPACITY_BUSY, isPlaybookCapacityBusy } from "./playbookReads";
import styles from "./Playbooks.module.css";

export function PlaybookReadStatus({ failureReason, ...props }: ComponentProps<typeof QueryStatus> & { failureReason?: unknown }) {
  return isPlaybookCapacityBusy(failureReason ?? props.error)
    ? <p role="status" className={styles.meta}>{CAPACITY_BUSY}</p>
    : <QueryStatus {...props} />;
}
