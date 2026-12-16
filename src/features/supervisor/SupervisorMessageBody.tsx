import type { ReactNode } from "react";
import { Link } from "react-router";
import type { SupervisorMessage } from "../../api/adapters/supervisor";
import { scopeSearch } from "../../app/scope";
import styles from "./SupervisorConversation.module.css";

/** History has already validated these server spans against the unchanged body.
 * Neither body slices nor titles are parsed as HTML, Markdown or destinations. */
export function SupervisorMessageBody({ message }: { message: SupervisorMessage }) {
  const parts: ReactNode[] = [];
  let offset = 0;
  for (const ref of message.task_references ?? []) {
    parts.push(message.body.slice(offset, ref.start));
    parts.push(<Link key={ref.start} to={`/work/${encodeURIComponent(ref.task_id)}${scopeSearch({ kind: "project", project_id: ref.project_id })}`}>
      {ref.title.trim() ? ref.title : message.body.slice(ref.start, ref.end)}
    </Link>);
    offset = ref.end;
  }
  parts.push(message.body.slice(offset));
  return <p className={styles.body}>{parts}</p>;
}
