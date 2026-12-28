import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { ApiError } from "../../api/client";
import { playbookCatalogJson } from "../../api/playbookCatalogClient";
import { artifactDigest } from "../../api/adapters/loadedDefinitions";
import { adaptCatalog, CATALOG_CAPABILITY, mergeCatalogPages, sameCatalog, type CatalogItem, type CatalogActivation, type CatalogKind, type CatalogStamp, type CatalogRequest } from "../../api/adapters/playbookCatalog";
import { scopedKey } from "../../api/queryKeys";
import { useScope } from "../../app/scope";
import { useSession } from "../../app/session";
import { PlaybookReadStatus } from "./PlaybookReadStatus";
import { ActionButton, DetailList, Panel } from "../../components/layout/Workspace";
import { Digest, TechnicalIdentity, shortDigest, useBindingName } from "./identity";
import { Age, useObservedNow } from "./Age";
import { ActivationActions } from "./ActivationActions";
import { boundArtifacts } from "./definitionVersions";
import { DefinitionWorkspace } from "./DefinitionWorkspace";
import { PlaybookScopeUnavailable, playbookScopeUnavailable } from "./PlaybookScope";
import { humanize } from "./RunTimeline";
import { useMediaQuery } from "../../components/useMediaQuery";
import { readRetryDelay } from "../../api/retry";
import { capacityBusy, isPlaybookCapacityBusy, usePlaybookReadRetry } from "./playbookReads";
import styles from "./Playbooks.module.css";

class ExactCatalogConflict extends ApiError {
  constructor(readonly stamp: CatalogStamp, readonly selection: string) { super("http", "Catalog changed during exact read", { status: 409 }); }
}

type CatalogRead = { kind: CatalogKind; project: string | null; request: CatalogRequest };
async function readExactCatalog({ kind, project, request }: CatalogRead, signal: AbortSignal, refused: RefObject<ExactCatalogConflict | null>) {
  try {
    return adaptCatalog(await playbookCatalogJson(kind, project, request, signal), kind, project, request);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) throw error;
    if (!request.stamp || !request.exact) throw error;
    const conflict = new ExactCatalogConflict(request.stamp, request.exact);
    if (!signal.aborted) refused.current = conflict;
    throw conflict;
  }
}

function catalogIdentity(stamp?: CatalogStamp) {
  return { namespace: stamp?.namespace.id, generation: stamp?.namespace.generation, incarnation: stamp?.incarnation, metadataRevision: stamp?.metadataRevision };
}

function catalogGroups(rows: CatalogItem[]) {
  const groups = new Map<string, CatalogItem[]>();
  for (const item of rows) {
    const key = item.kind === "definition" ? JSON.stringify([item.scope, item.name]) : item.key;
    const group = groups.get(key);
    if (group) group.push(item); else groups.set(key, [item]);
  }
  return groups;
}

export function CurrentCatalog({ kind }: { kind: CatalogKind }) {
  const queryClient = useQueryClient();
  const retry = usePlaybookReadRetry();
  const { bootstrap, queryContext } = useSession(); const [scope] = useScope(); const [params, setParams] = useSearchParams();
  const capability = bootstrap.capability(CATALOG_CAPABILITY), project = scope.kind === "project" ? scope.project_id : null;
  const compact = useMediaQuery("(max-width: 1199px)");
  const parameter = kind === "definitions" ? "definition" : "activation", selected = params.get(parameter), validSelection = selected === null || artifactDigest(selected);
  const [epoch, setEpoch] = useState(0);
  const pages = useInfiniteQuery({ ...retry, queryKey: scopedKey(queryContext, scope, "playbook-current-catalog", { kind, epoch }), initialPageParam: null as CatalogRequest | null, enabled: capability.enabled, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ pageParam, signal }) => adaptCatalog(await playbookCatalogJson(kind, project, pageParam ?? {}, signal), kind, project, pageParam ?? {}),
    getNextPageParam: (last, all): CatalogRequest | undefined => all.length < 4 && last.next ? { after: last.next, stamp: last } : undefined });
  let rows: ReturnType<typeof mergeCatalogPages> = [], invalid: unknown = null;
  try { if (pages.data) rows = mergeCatalogPages(pages.data.pages); } catch (error) { invalid = error; }
  const stamp = pages.data?.pages[0], detailRequest = { exact: selected, stamp }, refused = useRef<ExactCatalogConflict | null>(null);
  const readable = capability.enabled && !!stamp && !pages.isError && !invalid;
  const detail = useQuery({ ...retry, queryKey: scopedKey(queryContext, scope, "playbook-current-catalog-detail", { kind, selected, epoch, ...catalogIdentity(stamp) }), enabled: readable && !!selected && validSelection, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: ({ signal }) => readExactCatalog({ kind, project, request: detailRequest }, signal, refused) });
  useLayoutEffect(() => {
    if (!capability.enabled) {
      // A disabled observer retains data. Clear this feature's source context
      // while hidden, before a later capability gain can paint it as current.
      refused.current = null;
      const predicate = (query: { queryKey: readonly unknown[] }) => query.queryKey.includes("playbook-current-catalog") || query.queryKey.includes("playbook-current-catalog-detail");
      void queryClient.cancelQueries({ predicate }); queryClient.removeQueries({ predicate }); setEpoch(value => value + 1);
    }
  }, [capability.enabled, queryClient]);
  const now = useObservedNow(stamp?.observedAt, pages.dataUpdatedAt);
  const knownConflict = stamp && refused.current && sameCatalog(stamp, refused.current.stamp) ? refused.current : null;
  const refresh = useCallback(() => { refused.current = null; setEpoch(value => value + 1); }, []);
  const reloadedSelection = useRef<string | null>(null);
  const recovering = readable && knownConflict?.selection === selected && reloadedSelection.current !== selected;
  useLayoutEffect(() => {
    if (reloadedSelection.current !== selected) reloadedSelection.current = null;
    if (!recovering) return;
    // The next epoch starts at the first page. The selected detail then uses its new stamp.
    reloadedSelection.current = selected;
    refresh();
  }, [recovering, refresh, selected]);
  const row = detail.data?.items[0], heading = useRef<HTMLHeadingElement>(null), previous = useRef<string | null>(null), buttons = useRef(new Map<string, HTMLButtonElement>()), rosterSummary = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (row && !detail.isError) heading.current?.focus(); else if (!selected && previous.current) (buttons.current.get(previous.current) ?? rosterSummary.current)?.focus(); previous.current = selected; }, [selected, row, detail.isError]);
  function select(key: string | null) { setParams(old => { const next = new URLSearchParams(old); if (key) next.set(parameter, key); else next.delete(parameter); return next; }); }
  // The same back control as a run: a link to the unselected list, shown on phone detail pages.
  const listSearch = (() => { const next = new URLSearchParams(params); next.delete(parameter); return next.toString(); })();
  const back = (onClick?: () => void) => <Link className={styles.mobileBack} to={{ pathname: "/playbooks", search: listSearch }} onClick={onClick}>{kind === "definitions" ? "All playbooks" : "All deployments"}</Link>;
  const title = kind === "definitions" ? "Playbook library" : "Deployments", singular = kind === "definitions" ? "definition" : "activation";
  const groups = catalogGroups(rows);
  const versions = useQuery({
    queryKey: scopedKey(queryContext, scope, "playbook-current-catalog", { bindingsForVersions: true, epoch,
      ...catalogIdentity(stamp) }),
    enabled: readable && [...groups.values()].some(group => group.length > 1),
    queryFn: ({signal}) => boundArtifacts(project, stamp!, signal), gcTime: 0,
    retry: (_count, error) => isPlaybookCapacityBusy(error),
    retryDelay: readRetryDelay,
  });
  function primary(group: CatalogItem[]) {
    if (group.length === 1) return group[0];
    const bound = group.filter(item => !versions.isError && versions.data?.has(item.artifact));
    return bound.length === 1 ? bound[0] : undefined;
  }
  const initial = primary(groups.values().next().value ?? []);
  const first = !compact && !selected && initial?.kind === "definition" ? initial : null;
  const bindingName = useBindingName();
  const itemName = (item: CatalogItem) => item.kind === "definition" ? humanize(item.name) : bindingName(item.binding);
  function versionButton(item: CatalogItem, label?: string) {
    return <button ref={element => { if (element) buttons.current.set(item.key, element); else buttons.current.delete(item.key); }} className={styles.definitionLink}
      data-selected={item.key === (selected ?? first?.key)} aria-pressed={item.key === (selected ?? first?.key)} onClick={() => select(item.key)}>
      <strong title={item.kind === "definition" ? item.name : item.binding}>{itemName(item)}</strong>
      <span>{label ?? (item.kind === "definition" ? `${item.entries.length} ${item.entries.length === 1 ? "entry point" : "entry points"}` : `Binding revision ${item.revision}`)} · <small className={styles.pin} title={item.artifact}>{shortDigest(item.artifact)}</small></span>
    </button>;
  }
  if (!capability.enabled) return <Panel title={title}>{selected && back()}<p role="status">{capability.reason}</p></Panel>;
  if (playbookScopeUnavailable(project, pages.error)) return <PlaybookScopeUnavailable title={title} />;
  if (!pages.data || pages.isError || invalid || knownConflict || capacityBusy(pages)) return <Panel title={title}>
    {selected && back(refresh)}
    <PlaybookReadStatus failureReason={pages.failureReason} status={!recovering && (pages.isError || invalid || knownConflict) ? "error" : "pending"} error={invalid ?? knownConflict ?? pages.error} label={`current playbook ${kind}`} onRetry={refresh} />
  </Panel>;
  return <div className={kind === "definitions" ? `${styles.workspace} ${styles.libraryWorkspace}` : styles.workspace} data-focused={Boolean(selected)}>
    {selected && back()}
    <Panel title={title} description={kind === "definitions" ? stamp?.namespace.name : "See which versions are used for new runs and manage version changes."} className={styles.roster}>
      {rows.length === 0 && <p>{kind === "definitions" ? "No playbooks are installed here." : "No deployments are configured here."}</p>}
      <ul className={styles.runs} aria-label={`Current playbook ${kind}`}>{[...groups].map(([key, group]) => {
        if (group.length === 1) return <li key={key}>{versionButton(group[0]!)}</li>;
        const current = primary(group);
        const others = group.filter(item => item !== current);
        const definition = group[0]!;
        const name = itemName(definition);
        return <li key={key}>
          {current && versionButton(current, "Currently bound")}
          <details className={styles.versions} open={others.some(item => selected === item.key) || undefined}>
            <summary aria-label={current ? `Other versions of ${name} (${others.length})` : undefined}>{current ? `Other versions (${others.length})` : `${name} · ${group.length} versions`}</summary>
            {others.map(item => <div key={item.key}>{versionButton(item, !versions.isError && versions.data?.has(item.artifact) ? "Currently bound" : versions.data && !versions.isError ? "Retained version" : "Version")}</div>)}
          </details>
        </li>;
      })}</ul>
      {versions.isError && <p role="status">Current bindings could not be verified. Refresh to check again.</p>}
      {pages.hasNextPage && <ActionButton disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>Load more {kind === "definitions" ? "playbooks" : "deployments"}</ActionButton>}
      {pages.data.pages.length === 4 && pages.data.pages.at(-1)!.next && <p className={styles.meta}>Showing {rows.length} of the available items.</p>}
      <div className={styles.catalogFooter}>
        <p ref={rosterSummary} tabIndex={-1} className={styles.meta}>Observed <Age at={stamp!.observedAt} now={now} /></p>
        <ActionButton disabled={pages.isFetching || detail.isFetching} onClick={refresh}>Refresh</ActionButton>
      </div>
    </Panel>
    {!selected ? first ? <DefinitionWorkspace item={first} namespace={stamp!.namespace} heading={heading} />
      : kind === "activations" && rows.length > 0 ? <Panel title="Select a deployment" className={styles.previewOnly}><p>Open a binding to see its active version, start controls, and rollback options.</p></Panel> : null
      : !validSelection ? <Panel title={`Invalid ${singular} selection`}><p>Choose an item from this namespace.</p></Panel>
      : detail.error instanceof ExactCatalogConflict ? <Panel title="Selection changed"><p>The catalog changed while this selection loaded. Choose an item from the current list.</p><ActionButton onClick={refresh}>Refresh selection</ActionButton></Panel>
      : !detail.data || detail.isError || capacityBusy(detail) ? <Panel title={`${title} inspection`}><PlaybookReadStatus failureReason={detail.failureReason} status={detail.isError ? "error" : "pending"} error={detail.error} label={`this current ${singular}`} onRetry={refresh} /></Panel>
      : !row ? <Panel title={`${singular === "definition" ? "Definition" : "Activation"} not represented`}><p>This item is not represented in the observed current namespace.</p></Panel>
      : row.kind === "definition" ? <DefinitionWorkspace item={row} namespace={stamp!.namespace} heading={heading} /> : <ActivationDetails item={row} name={itemName(row)} project={stamp!.namespace.projectId} heading={heading} selectDefinition={() => setParams(old => { const next = new URLSearchParams(old); next.set("view", "library"); next.delete("activation"); next.set("definition", row.artifact); return next; })} />}
  </div>;
}
function ActivationDetails({ item, name, project, heading, selectDefinition }: { item: CatalogActivation; name: string; project: string; heading: React.RefObject<HTMLHeadingElement | null>; selectDefinition(): void }) {
  return <section className={styles.inspector} aria-label={`Activation ${item.binding}`}>
    <div className={styles.runHeading}><h2 className={styles.definitionHeading} ref={heading} tabIndex={-1}>{name}</h2></div>
    <Panel title="Active version"><DetailList className={styles.definitionFacts}><dt>Artifact</dt><dd><Digest value={item.artifact} /></dd><dt>Binding revision</dt><dd>{item.revision}</dd></DetailList><ActionButton onClick={selectDefinition}>View workflow</ActionButton>
      <TechnicalIdentity><dt>Artifact</dt><dd className={styles.pin}>{item.artifact}</dd><dt>Binding</dt><dd className={styles.pin}>{item.binding}</dd></TechnicalIdentity></Panel>
    <ActivationActions item={item} project={project} />
    <Panel title="Stored controls"><DetailList className={styles.definitionFacts}><dt>New calls</dt><dd>{item.controls.calls ? "Enabled" : "Disabled"}</dd><dt>Event starts</dt><dd>{item.controls.events ? "Enabled" : "Disabled"}</dd><dt>Execution</dt><dd>{item.controls.execution ? "Enabled" : "Disabled"}</dd><dt>Artifact execution denied</dt><dd>{item.executionDenied ? "Yes" : "No"}</dd></DetailList><p className={styles.meta}>These controls do not establish current grant validity or readiness.</p></Panel>
  </section>;
}
