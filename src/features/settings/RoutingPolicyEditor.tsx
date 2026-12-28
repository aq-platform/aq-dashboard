import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { ApiError } from "../../api/client";
import { authorPlaybookSourceAgain, rollBackPlaybookSource, SOURCE_GAP_SENTENCES, type SourceView } from "../../api/playbookSources";
import { queryKey } from "../../api/queryKeys";
import { readRoutingPolicy, setRouting, type RoutingPolicyState } from "../../api/routing";
import { useSession } from "../../app/session";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { PlaybookSourceStatus } from "./PlaybookSourceStatus";
import { TASK_ROUTE_PREFERENCES } from "../work/taskRouting";
import styles from "./RoutingPolicyEditor.module.css";

function useRoutingPolicy(pollMs: number) {
  const { queryContext } = useSession();
  const client = useQueryClient();
  const key = queryKey(queryContext, "routing-policy", {});
  const routing = useQuery({ queryKey: key, queryFn: ({ signal }) => readRoutingPolicy(signal), retry: false,
    // A read that failed stops the polling; the error line below says so.
    refetchInterval: current => current.state.status !== "error" && current.state.data?.source?.latest?.status === "running" ? pollMs : false });
  const toggle = useMutation({ mutationFn: setRouting, onSuccess: enabled => client.setQueryData<RoutingPolicyState>(key, state => state && { ...state, enabled }) });
  // The view the server sends back is used at once, and the source is read again, so the screen cannot stay stale (and a new run starts the polling).
  const show = (view: SourceView) => client.setQueryData<RoutingPolicyState>(key, state => state && { ...state, source: view, gap: null });
  const reread = () => client.invalidateQueries({ queryKey: key });
  const rollback = useMutation({ mutationFn: rollBackPlaybookSource, onSuccess: show, onSettled: reread });
  const again = useMutation({ mutationFn: authorPlaybookSourceAgain, onSuccess: show, onSettled: reread });
  return { routing, toggle, rollback, again };
}

function CompiledPolicy({ state, operations }: { state: RoutingPolicyState; operations: ReturnType<typeof useRoutingPolicy> }) {
  const { toggle, rollback, again } = operations;
  const source = state.source;
  return <div className={styles.compiled}>
        {source
          ? <PlaybookSourceStatus source={source} onRollback={() => rollback.mutateAsync(source.id)} onAuthorAgain={() => again.mutateAsync(source.id)} />
          : <p className={styles.meta} role="status">{SOURCE_GAP_SENTENCES[state.gap ?? "missing"]}</p>}
        <label className={styles.switch}>
          <input type="checkbox" role="switch" checked={state.enabled} disabled={(!source?.active && !state.enabled) || toggle.isPending} onChange={event => toggle.mutate(event.target.checked)} />
          Route tasks with this playbook
        </label>
        {toggle.isError && <p className={styles.warning} role="alert">{toggle.error instanceof ApiError && toggle.error.serverMessage ? toggle.error.serverMessage : "Routing could not be changed."}</p>}
      </div>;
}

/** The routing text is the description of the library playbook `routing`. */
const ROUTING_PLAYBOOK = "/playbooks?playbook=routing&playbookTab=description";

/** Where the routing text is edited, what the authoring agent made of it, and the routing switch. */
export function RoutingPolicyEditor({ pollMs = 2000 }: { /** How often to re-read a run in progress; only tests change it. */ pollMs?: number }) {
  const { bootstrap } = useSession();
  const operations = useRoutingPolicy(pollMs);
  const { routing } = operations;
  const state = routing.data;
  return <section className={styles.section} aria-labelledby="routing-policy-heading">
    <h3 id="routing-policy-heading">Routing policy</h3>
    <p className={styles.meta}>The text that says how tasks are routed is the routing playbook's description. <Link to={ROUTING_PLAYBOOK}>Edit it in the playbook library</Link>, then compile it there to put it in force.</p>
    {bootstrap.capability(TASK_ROUTE_PREFERENCES).enabled && <p className={styles.meta}>
      A queued task’s route can express a provider or harness preference. AQ may use another eligible candidate.
    </p>}
    {!state ? <QueryStatus status={routing.isError ? "error" : "pending"} error={routing.error} label="routing policy" onRetry={() => void routing.refetch()} /> : <>
      {routing.isError && <p className={styles.meta} role="status">The routing playbook could not be refreshed. Showing the last view.</p>}
      <CompiledPolicy state={state} operations={operations} />
    </>}
  </section>;
}
