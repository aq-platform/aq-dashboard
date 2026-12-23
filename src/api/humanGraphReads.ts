import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ContractError } from "./adapters/contract";
import { apiGet } from "./client";
import { queryKey } from "./queryKeys";
import { PANEL_READ, useSession } from "../app/session";
import { workListParams } from "../features/work/workListParams";
import type { WorkStateFilter } from "../features/work/labels";
import { LABEL_PARAM } from "./adapters/labelProgress";
import { adaptGraphDetail, adaptGraphNeighborhood, adaptGraphPage, GRAPH_MAX_PAGES, GRAPH_PAGE_SIZE, validGraphId, type GraphNode } from "./adapters/humanGraph";
export function graphPath(project:string,kind:GraphNode["kind"],id?:string) {
  return `/api/human/projects/${encodeURIComponent(project)}/${kind === "task" ? "tasks" : "knowledge"}${id ? `/${encodeURIComponent(id)}` : ""}`;
}
function graphListParams(search: string, cursor: string | null, label?: string | null): URLSearchParams {
  const params = new URLSearchParams({ limit: String(GRAPH_PAGE_SIZE) });
  if (search) params.set("q", search);
  if (label) params.set(LABEL_PARAM, label);
  if (cursor) params.set("cursor", cursor);
  return params;
}
function isOpenTask(node: GraphNode): boolean { return node.task_state === "active" || node.task_state === "draft"; }

/** Graph reads use the app's read retry policy: 503 "Graph read unavailable" is capacity, not an answer (WD-07, §2B). */
/** `label` is an exact server-side filter; a returned row without it means the server ignored the filter. */
export function useGraphList(project:string,kind:GraphNode["kind"],q:string,openOnly=false,label:string|null=null,state?:WorkStateFilter) {
  const {queryContext}=useSession();
  return useInfiniteQuery({
    queryKey:queryKey(queryContext,"human-graph-list",{project,kind,q,openOnly,state,...(label?{label}:{})}),enabled:validGraphId(project),initialPageParam:null as string|null,
    queryFn:async({pageParam,signal})=>{
      let cursor = pageParam;
      const seen = new Set<string | null>();
      for (;;) {
        if (seen.has(cursor)) throw new ContractError("Repeated task list cursor");
        seen.add(cursor);
        const params = state ? workListParams(state, q, label, GRAPH_PAGE_SIZE) : graphListParams(q, cursor, label);
        if (cursor) params.set("cursor", cursor);
        const page = adaptGraphPage(await apiGet<unknown>(`${graphPath(project,kind)}?${params}`,signal),project,kind);
        if (label && page.data.items.some(node => !node.labels.includes(label))) throw new ContractError("Task list ignored the label filter");
        if (!openOnly) return page;
        const items = page.data.items.filter(isOpenTask);
        cursor = page.data.next_cursor;
        // Limit each read to four source pages even when a project has a long closed history.
        const reachedEnd = !cursor || seen.size === GRAPH_MAX_PAGES;
        if (items.length || reachedEnd) {
          return {...page, data:{...page.data, items}};
        }
      }
    },
    getNextPageParam:(last,all,_param,previous)=>{
      const count = all.reduce((total,p) => total + p.data.items.length, 0);
      const more = openOnly ? count < GRAPH_MAX_PAGES * GRAPH_PAGE_SIZE : all.length < GRAPH_MAX_PAGES;
      return more && last.data.next_cursor && !previous.includes(last.data.next_cursor) ? last.data.next_cursor : undefined;
    },
    // A label-filtered list reports its failures in the list panel, like the label summary beside it.
    refetchOnWindowFocus:false,refetchOnMount:false,refetchInterval:state ? 20_000 : false,...(label?{meta:PANEL_READ}:{}),
  });
}
export function useGraphDetail(project:string,kind:GraphNode["kind"],id:string,pinned?:string,refetchInterval?:number) {
  const {queryContext}=useSession();
  return useQuery({queryKey:queryKey(queryContext,"human-graph-detail",{project,kind,id,pinned}),enabled:validGraphId(project)&&validGraphId(id),refetchInterval,
    queryFn:async({signal})=>adaptGraphDetail(await apiGet<unknown>(`${graphPath(project,kind,id)}${pinned?`?revision=${encodeURIComponent(pinned)}`:""}`,signal),project,kind,id,pinned),
  });
}
export function useGraphNeighborhood(project:string,root:string) {
  const {queryContext}=useSession();
  return useQuery({queryKey:queryKey(queryContext,"human-graph-neighborhood",{project,root}),enabled:validGraphId(project)&&validGraphId(root),
    queryFn:async({signal})=>adaptGraphNeighborhood(await apiGet<unknown>(`${graphPath(project,"task",root)}/graph`,signal),project,root),
  });
}
