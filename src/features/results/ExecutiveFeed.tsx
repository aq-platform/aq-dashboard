import { useId, type ReactNode } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { CircleCheck } from "lucide-react";
import { apiGet, ApiError, isProtectedReadFailure } from "../../api/client";
import { adaptHighlights, adaptProgress, ResultsViewError, viewScoped } from "../../api/adapters/resultsFeedback";
import { scopedKey } from "../../api/queryKeys";
import type { HighlightItem, ProgressEntry, Scope } from "../../api/wire/resultsFeedback";
import { PANEL_READ, useSession } from "../../app/session";
import { Icon } from "../../components/icons";
import { ActionButton } from "../../components/layout/Workspace";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { formatAge } from "../../components/time/relative";
import { useServerNow } from "../../components/time/useServerNow";
import { MilestoneMedia } from "./MilestoneMedia";
import { ResultMediaWindow } from "./ResultMedia";
import styles from "./Results.module.css";

export function ExecutiveFeed({ scope, projects }: { scope: Scope; projects: readonly { id: string; label: string }[] }) {
  const { queryContext } = useSession();
  const scopeParams = new URLSearchParams({ scope: scope.kind });
  if (scope.kind === "project") scopeParams.set("project_id", scope.project_id);
  const progress = useQuery({
    queryKey: scopedKey(queryContext, scope, "result-progress", {}),
    meta: PANEL_READ,
    queryFn: async ({ signal }) => {
      const raw = await apiGet<unknown>(`/api/v1/results/progress?${scopeParams}`, signal);
      return viewScoped(() => adaptProgress(raw, scope));
    },
  });
  const highlights = useInfiniteQuery({
    queryKey: scopedKey(queryContext, scope, "result-highlights", {}),
    meta: PANEL_READ,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      const params = new URLSearchParams(scopeParams);
      if (pageParam) params.set("cursor", pageParam);
      const raw = await apiGet<unknown>(`/api/v1/results/highlights?${params}`, signal);
      return viewScoped(() => adaptHighlights(raw, scope));
    },
    getNextPageParam: (last, _pages, _param, pageParams) =>
      last.next_cursor && !pageParams.includes(last.next_cursor) ? last.next_cursor : undefined,
  });
  const now = useServerNow(highlights.data?.pages[0]?.anchor);
  const cards = highlights.data?.pages.flatMap(page => page.items) ?? [];
  const projectName = (id: string) => projects.find(project => project.id === id)?.label ?? `Project ${id.slice(-8)}`;

  return <div className={styles.columns}>
    <div className={styles.feedColumn}>
      <section className={styles.feedSection} aria-labelledby="results-progress-heading">
        <h2 id="results-progress-heading" className={styles.title}>Specs in progress</h2>
        {progress.isSuccess
          ? progress.data.items.length > 0
            ? <ul className={styles.specs} role="list">{progress.data.items.map(spec =>
              <li key={JSON.stringify([spec.project_id, spec.label])}><SpecProgressCard spec={spec} project={projectName(spec.project_id)} /></li>
            )}</ul>
            : <p className={styles.empty}>No specs in progress.</p>
          : <FeedStatus query={progress} label="spec progress" />}
      </section>
      <section className={styles.feedSection} aria-labelledby="results-highlights-heading">
        <h2 id="results-highlights-heading" className={styles.title}>Highlights</h2>
        {highlights.isSuccess || highlights.isFetchNextPageError && !isProtectedReadFailure(highlights.error) ? <>
          <ResultMediaWindow keys={cards.filter(item => item.kind === "milestone" && item.media.length).map(item => item.id)}>
            {cards.length ? <ul className={styles.feed} role="list">{cards.map(item =>
              <li key={item.id}>
                {item.kind === "milestone"
                  ? <MilestoneCard item={item} project={projectName(item.project_id)} now={now}
                      media={item.media.length > 0 && <MilestoneMedia item={item} />} />
                  : <SpecCompletedCard item={item} project={projectName(item.project_id)} now={now} />}
              </li>
            )}</ul> : <HighlightsEmpty />}
          </ResultMediaWindow>
          {highlights.isError && <FeedStatus query={highlights} label="highlights" />}
          {highlights.hasNextPage && <ActionButton disabled={highlights.isFetching} onClick={() => void highlights.fetchNextPage()}>
            Load more highlights
          </ActionButton>}
        </> : <FeedStatus query={highlights} label="highlights" />}
      </section>
    </div>
  </div>;
}

function FeedStatus({ query, label }: {
  query: { isError: boolean; error: unknown; refetch(): Promise<unknown> };
  label: string;
}) {
  if (query.error instanceof ResultsViewError || query.error instanceof ApiError &&
    (query.error.status === 404 || query.error.kind === "contract")) {
    return <p className={styles.empty} role="status">{label === "highlights" ? "Highlights are unavailable." : "Spec progress is unavailable."}</p>;
  }
  return <QueryStatus status={query.isError ? "error" : "pending"} error={query.error}
    label={label} retryLabel={label} onRetry={() => void query.refetch()} />;
}

export function HighlightsEmpty() {
  return <p className={styles.empty}>No milestones yet. Completed work shows as progress on its spec above.</p>;
}

export function SpecProgressCard({ spec, project }: { spec: ProgressEntry; project: string }) {
  const heading = useId();
  const estimated = spec.points_total > 0;
  const max = estimated ? spec.points_total : spec.tasks_total;
  const value = estimated ? spec.points_completed : spec.tasks_completed;
  const complete = spec.tasks_completed === spec.tasks_total;
  return <article className={styles.card} aria-labelledby={heading}>
    <h3 id={heading} className={styles.title}>{spec.label}</h3>
    <p className={styles.meta}>{project}</p>
    <progress className={styles.progress} aria-labelledby={heading} max={max} value={value}
      aria-valuetext={`${value} of ${max} ${estimated ? "story points" : "tasks"} done`} />
    <p className={styles.progressCount}>
      {spec.tasks_completed} of {spec.tasks_total} done{estimated && ` · ${value} of ${max} story points`}
      {complete && <span className={`${styles.status} ${styles.success}`}>Complete</span>}
    </p>
    {spec.recent.length > 0 && <ul className={styles.deliveredTasks} role="list" aria-label="Recently completed tasks">
      {spec.recent.map(task => <li key={task.task_id}>
        <Icon icon={CircleCheck} size={15} /><span className="visually-hidden">Completed </span>
        <span className={styles.recentTitle} title={task.title}>{task.title}</span>
      </li>)}
    </ul>}
  </article>;
}

function externalUrl(value?: string | null) {
  if (!value) return undefined;
  const url = URL.parse(value);
  return url && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
}

export function MilestoneCard({ item, project, now, media }: { item: HighlightItem; project: string; now: string | null; media?: ReactNode }) {
  const heading = useId();
  const demo = externalUrl(item.demo_url);
  const pr = externalUrl(item.pull_request_url);
  return <article className={styles.card} aria-labelledby={heading}>
    <header className={styles.heading}>
      <h3 id={heading} className={styles.title}>{item.headline}</h3>
      <p className={styles.meta}>{project} · <DeliveryTime at={item.delivered_at_ms} now={now} /></p>
    </header>
    <p className={styles.summary}>{item.summary}</p>
    {media}
    {(demo || pr) && <footer className={styles.highlightLinks}>
      {demo && <a className={styles.secondary} href={demo}>Open demo</a>}
      {pr && <a className={styles.secondary} href={pr}>Open pull request</a>}
    </footer>}
  </article>;
}

function DeliveryTime({ at, now }: { at: number; now: string | null }) {
  const date = new Date(at);
  const iso = date.toISOString();
  const absolute = date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return <time dateTime={iso} title={absolute}>{now ? formatAge(now, iso) : absolute}</time>;
}

export function SpecCompletedCard({ item, project, now }: { item: HighlightItem; project: string; now: string | null }) {
  const heading = useId();
  const count = item.delivered_tasks.length;
  return <article className={styles.card} aria-labelledby={heading}>
    <header className={styles.highlightHeader}>
      <span className={`${styles.mediaIcon} ${styles.success}`}><Icon icon={CircleCheck} size={20} /></span>
      <div className={styles.heading}>
        <h3 id={heading} className={styles.title}>{item.label}</h3>
        <p className={styles.meta}>{project} · <DeliveryTime at={item.delivered_at_ms} now={now} /></p>
      </div>
    </header>
    <p>All {count} {count === 1 ? "task" : "tasks"} delivered</p>
    <ul className={styles.deliveredTasks} role="list" aria-label="Delivered tasks">
      {item.delivered_tasks.map(task => <li key={task.task_id}><Icon icon={CircleCheck} size={15} />{task.title}</li>)}
    </ul>
  </article>;
}
