import { TASK_STATUS_LABEL } from "./labels";
import { StatusIcon } from "./StatusIcon";
import styles from "./TaskStatusLegend.module.css";

export function TaskStatusLegend() {
  return <ul className={styles.legend} aria-label="Delivery status legend">
    {(["held", "awaiting_checks", "merge_queued"] as const).map(status =>
      <li key={status}><StatusIcon status={status} decorative size={14} />{TASK_STATUS_LABEL[status]}</li>)}
  </ul>;
}
