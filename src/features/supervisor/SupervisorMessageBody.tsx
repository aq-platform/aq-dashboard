import type { SupervisorMessage } from "../../api/adapters/supervisor";
import { SupervisorMarkdown } from "./SupervisorMarkdown";

/** History has already validated these server spans against the unchanged body.
 * Both author and supervisor bodies render through the shared safe Markdown renderer. */
export function SupervisorMessageBody({ message }: { message: SupervisorMessage }) {
  return <SupervisorMarkdown source={message.body} taskReferences={message.task_references} />;
}
