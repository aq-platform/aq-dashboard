import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet, isMissingResource } from "../../api/client";
import { isImageArtifact, type MediaArtifact, type MediaBinding, type MediaPage } from "../../api/adapters/resultMedia";
import { adaptResultDetail, adaptResultsFeed, mediaBinding, viewScoped } from "../../api/adapters/resultsFeedback";
import { apiPath } from "../../api/mount";
import { queryKey } from "../../api/queryKeys";
import { resultMediaPath } from "../../api/resultMediaClient";
import type { HighlightItem, RevisionRef } from "../../api/wire/resultsFeedback";
import { PANEL_READ, useSession } from "../../app/session";
import { ActionButton } from "../../components/layout/Workspace";
import { useMediaListing, useMediaPreview } from "./ResultMedia";
import { useMediaRetention, VerifiedImage } from "./VerifiedResultImage";
import styles from "./ResultMedia.module.css";

async function findMediaBinding(item: HighlightItem, signal: AbortSignal): Promise<MediaBinding | null> {
  if (!item.task_id) return null;
  const project = item.project_id;
  const scope = { kind: "project", project_id: project } as const;
  // The highlight pins artifacts by ID and input digest. The attempts read
  // carries those same pins alongside the exact report's media binding.
  const params = new URLSearchParams({ scope: scope.kind, project_id: project, task_id: item.task_id, limit: "10" });
  const matches = (detail: ReturnType<typeof adaptResultDetail>) =>
    detail.result.task_id === item.task_id && item.media.some(media =>
      detail.assessment.artifacts.some(pin => pin.artifact_id === media.artifact_id && pin.digest === media.digest));
  const parents: RevisionRef[] = [];
  const visitedCursors = new Set<string>();
  for (;;) {
    const raw = await apiGet<unknown>(`/api/v1/results?${params}`, signal);
    const page = viewScoped(() => adaptResultsFeed(raw, scope));
    const match = page.items.find(matches);
    if (match) return mediaBinding(match);
    for (const detail of page.items) {
      if (detail.result.task_id === item.task_id) parents.push(...detail.revision.parent_results);
    }
    if (!page.next_cursor || visitedCursors.has(page.next_cursor)) break;
    visitedCursors.add(page.next_cursor);
    params.set("cursor", page.next_cursor);
  }
  // The attempts list contains the latest revision; the stored highlight can
  // still refer to a retained capture on one of its earlier revisions.
  const visitedRevisions = new Set<string>();
  for (const parent of parents) {
    const key = `${parent.result_id}/revisions/${parent.revision}`;
    if (visitedRevisions.has(key)) continue;
    visitedRevisions.add(key);
    try {
      const raw = await apiGet<unknown>(`/api/v1/results/${key}?project_id=${project}`, signal);
      const detail = viewScoped(() => adaptResultDetail(raw, { id: parent.result_id, revision: parent.revision }, project));
      if (matches(detail)) return mediaBinding(detail);
      if (detail.result.task_id === item.task_id) parents.push(...detail.revision.parent_results);
    } catch (error) {
      if (!isMissingResource(error)) throw error;
    }
  }
  return null;
}

export function MilestoneMedia({ item }: { item: HighlightItem }) {
  const { queryContext } = useSession();
  const preview = useMediaPreview(item.id);
  const focusOnLoad = useRef(false);
  const binding = useQuery({
    queryKey: queryKey(queryContext, "highlight-media-binding", { highlight: item.id, media: item.media }),
    meta: PANEL_READ,
    enabled: preview.active,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => findMediaBinding(item, signal),
  });
  if (!preview.enabled) return <p role="status">Media unavailable.</p>;
  return <div ref={preview.element} className={styles.surface}>
    {preview.active
      ? <div ref={element => {
          if (element && focusOnLoad.current) {
            focusOnLoad.current = false;
            element.focus();
          }
        }} role="group" aria-label={`Media for ${item.headline}`} tabIndex={-1}>
          {binding.isPending ? <p className={styles.frame} role="status">Loading media…</p>
            : binding.isError || !binding.data ? <p className={styles.frame} role="status">Media unavailable.</p>
            : <MilestoneGallery item={item} binding={binding.data} expand={preview.expand} />}
        </div>
      : <div className={styles.placeholder}><ActionButton aria-label={`View media for ${item.headline}`} onClick={() => {
          focusOnLoad.current = true;
          preview.prefer();
        }}>View media</ActionButton></div>}
  </div>;
}

function MilestoneGallery({ item, binding, expand }: {
  item: HighlightItem;
  binding: MediaBinding;
  expand: ReturnType<typeof useMediaPreview>["expand"];
}) {
  const listing = useMediaListing(binding);
  const [selected, setSelected] = useState(0);
  if (listing.isPending) return <p className={styles.frame} role="status">Loading media…</p>;
  if (listing.isError) return <p className={styles.frame} role="status">Media unavailable.</p>;
  const { page, started } = listing.data;
  const media = item.media[selected]!;
  const artifact = page.items.find(artifact =>
    artifact.receipt.artifact_id === media.artifact_id && artifact.receipt.input.digest === media.digest
    && isImageArtifact(artifact) === (media.kind === "image"));
  const available = artifact?.availability.state === "available";
  return <div className={styles.gallery}>
    <div className={styles.frame}>
      {available ? media.kind === "image"
        ? <VerifiedImage binding={binding} artifact={artifact} page={page} started={started} variant="preview" alt={item.headline} />
        : <MilestoneVideo key={media.artifact_id} binding={binding} artifact={artifact} page={page} started={started} headline={item.headline} />
        : <p role="status">This {media.kind} is unavailable.</p>}
    </div>
    {(item.media.length > 1 || available && media.kind === "image") && <div className={styles.selector} role="group" aria-label="Media controls">
      {item.media.length > 1 && item.media.map((entry, index) =>
        <ActionButton key={entry.artifact_id} aria-pressed={selected === index} onClick={() => setSelected(index)}>
          {entry.kind === "image" ? "Image" : "Video"} {index + 1}
        </ActionButton>)}
      {available && media.kind === "image" && <ActionButton onClick={event =>
        expand({ binding, artifact, windowKey: item.id, headline: item.headline, returnFocus: event.currentTarget })
      }>Expand image</ActionButton>}
    </div>}
  </div>;
}

function MilestoneVideo({ binding, artifact, page, started, headline }: {
  binding: MediaBinding;
  artifact: MediaArtifact;
  page: MediaPage;
  started: number;
  headline: string;
}) {
  const [failed, setFailed] = useState(false);
  const retained = useMediaRetention({ artifact, page, started }, artifact.receipt_digest);
  if (failed || !retained) return <p role="status">This video is unavailable.</p>;
  // The owner media route checks the exact receipt and digest on each range request.
  const src = apiPath(`${resultMediaPath(binding)}/${encodeURIComponent(artifact.receipt.artifact_id)}/content?variant=render`);
  return <video controls playsInline preload="none" aria-label={headline} src={src} onError={() => setFailed(true)} />;
}
