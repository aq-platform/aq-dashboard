import { DestinationPage } from "../../app/DestinationPage";
import { useSession } from "../../app/session";
import { LabelProgressPage } from "./LabelProgress";

/** Work › Label progress: `/work/labels?label_prefix=&open_only=1`. */
export function Component() {
  const { bootstrap } = useSession();
  if (bootstrap.capability("human.graph.read").enabled) return <LabelProgressPage/>;
  return <DestinationPage id="work"><p>The server does not offer the task read contract supported by this dashboard.</p></DestinationPage>;
}
