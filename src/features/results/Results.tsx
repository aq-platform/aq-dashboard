import { useLatestSearchParams } from "../../app/useLatestSearchParams";
import {useEffect,useRef,useState,type KeyboardEvent,type ReactNode} from "react";
import {useInfiniteQuery} from "@tanstack/react-query";
import {Link,useParams} from "react-router";
import {apiGet,ApiError} from "../../api/client";
import {viewScoped,adaptResultsFeed,adaptResultDetail,mediaBinding,type ResultDetail} from "../../api/adapters/resultsFeedback";
import {ContractError} from "../../api/adapters/contract";
import {scopedKey} from "../../api/queryKeys";
import type {Scope} from "../../api/wire/proposed";
import {useReturnFocus} from "../../app/focusReturn";
import {useSession} from "../../app/session";
import {scopeSearch,useScope} from "../../app/scope";
import {useProjects} from "../../app/useProjects";
import {ScopePicker} from "../../components/ScopePicker";
import {nextTab} from "../../components/nextTab";
import {QueryStatus} from "../../components/QueryStatus/QueryStatus";
import {ActionButton} from "../../components/layout/Workspace";
import {Icon} from "../../components/icons";
import {useServerNow} from "../../components/time/useServerNow";
import {RefreshCw,SlidersHorizontal} from "lucide-react";
import {ResultMediaWindow,resultMediaKey} from "./ResultMedia";
import { ResultCard } from "./ResultCard";
import {ResultDiscussion} from "./ResultDiscussion";
import {FeedbackDraft} from "./FeedbackDraft";
import { useComments } from "./useResultComments";
import {ExecutiveFeed} from "./ExecutiveFeed";
import styles from "./Results.module.css";
const ranges=[['any','Any time'],['24h','Last 24 hours'],['7d','Last 7 days'],['30d','Last 30 days'],['custom','Custom…']] as const;
const rangeMs:Record<string,number>={"24h":864e5,"7d":7*864e5,"30d":30*864e5};
const medias=[['any','All media'],['image','Images'],['none','No media']] as const;
const modes=[['latest','Latest'],['needs_review','Needs review'],['following','Following']] as const;
/** What each tab holds, so an empty tab reads as empty rather than broken (RA-08; spec 0003: "not merely an unread card"). */
const EMPTY:Record<string,string>={
 latest:"No results in this scope and filter.",
 needs_review:"Nothing needs review. A result appears here while it has an open comment thread, a pending review decision, or required evidence that is still missing. Unreviewed alone doesn't count.",
 following:"You aren't following any results in this scope. Follow a result from its context and evidence to see it here.",
};
const UUID=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,REVISION=/^[0-9a-f]{64}$/;
/** A result read outside the selected project scope: neutral, never a retryable failure (RA-20). */
class OutsideScope extends Error{}
/** The time range when the URL names none (owner request 2026-12-10); "Any time" is then kept as an explicit range=any. */
const DEFAULT_RANGE="24h";
/** Filters live in the URL; "Custom…" without a date is no filter at all (RA-19). */
function feedFilters(params:URLSearchParams){
 const mode=modes.some(([value])=>value===params.get("mode"))?params.get("mode")!:"latest";
 const task=params.get("task")??"",media=params.get("media")??"any",since=params.get("since")??"",until=params.get("until")??"";
 const named=ranges.some(([value])=>value===params.get("range"))?params.get("range")!:since||until?"custom":params.has("range")?"any":DEFAULT_RANGE,range=named==="custom"&&!since&&!until?"any":named;
 return {mode,task,media,since,until,range};
}
const reading=new Map<string,number>();
const views = ["feed", "attempts"] as const;
type ResultsView = (typeof views)[number];
const viewTabId = (view: ResultsView) => `results-view-${view}`;
const viewPanelId = (view: ResultsView) => `results-view-panel-${view}`;
// Existing filtered links from Work, Decisions and bookmarks address the attempts list.
const hasAttemptFilters = (params: URLSearchParams) =>
  ["mode", "task", "media", "range", "since", "until", "feedback_operation"].some(name => params.has(name));

export function Results(){
 const [scope,setScope]=useScope(),[params,setParams]=useLatestSearchParams(),{resultId,revision}=useParams(),{queryContext,bootstrap}=useSession(),projects=useProjects();
 const [checking,setChecking]=useState(false),check=useRef<()=>void>(()=>undefined);
 const tabs = useRef<HTMLDivElement>(null);
 if(!bootstrap.capability("results.read").enabled)return <p>{capReason(bootstrap.capability("results.read"))}</p>;
 const f=feedFilters(params),exact=!!(resultId&&revision);
 const view = params.get("tab") === "feed" ? "feed" : params.get("tab") === "attempts" || hasAttemptFilters(params) ? "attempts" : "feed";
 const selectView = (next: ResultsView) => setParams(old => {
   const updated = new URLSearchParams(old);
   if (next === "feed" && !hasAttemptFilters(old)) updated.delete("tab");
   else updated.set("tab", next);
   return updated;
 });
 const projectOptions = projects.data?.view ?? [];
 // The toolbar lives outside the per-filter feed, so changing a tab or filter never remounts it and focus stays put (RA-06);
 // it also stays through loading and errors, so a filter can be corrected and a detail view keeps Back to results (RA-20).
 const attempts = (exact || view === "attempts") && <>
  <FeedToolbar exact={exact} scope={scope} {...f} checking={checking} projects={projectOptions} onScope={setScope} onCheck={()=>check.current()} onChange={changes=>setParams(old=>{const next=new URLSearchParams(old);for(const [name,value] of Object.entries(changes)){if(value)next.set(name,value);else next.delete(name);}return next;})}/>
  <Feed key={JSON.stringify([queryContext,scope,resultId,revision,f.mode,f.task,f.media,f.range,f.since,f.until])} scope={scope} checking={checking} onChecking={setChecking} checkRef={check}/>
 </>;
 return <div className={styles.layout}>
  {exact ? attempts : <>
   <div className={styles.viewToolbar}>
    <div ref={tabs} role="tablist" aria-label="Results view" className={styles.viewTabs} onKeyDown={event => {
      const next = nextTab(views, view, event.key);
      if (!next) return;
      event.preventDefault();
      tabs.current?.querySelector<HTMLButtonElement>(`#${viewTabId(next)}`)?.focus();
      if (next !== view) void selectView(next);
    }}>
     {views.map(value => <button key={value} type="button" role="tab" id={viewTabId(value)} aria-selected={view === value}
       aria-controls={viewPanelId(value)} tabIndex={view === value ? 0 : -1} onClick={() => { if (view !== value) void selectView(value); }}>
       {value === "feed" ? "Feed" : "All attempts"}
     </button>)}
    </div>
    {view === "feed" && <ScopePicker className={styles.picker} scope={scope} onChange={setScope} projects={projectOptions}/>}
   </div>
   <div role="tabpanel" id={viewPanelId("feed")} aria-labelledby={viewTabId("feed")} hidden={view !== "feed"} tabIndex={0}>
    {view === "feed" && <ExecutiveFeed scope={scope} projects={projectOptions}/>}
   </div>
   <div role="tabpanel" id={viewPanelId("attempts")} aria-labelledby={viewTabId("attempts")} hidden={view !== "attempts"}>
    {attempts && <div className={styles.tabpanel}>{attempts}</div>}
   </div>
  </>}
 </div>;
}
function Feed({scope,checking,onChecking:setChecking,checkRef}:{scope:Scope;checking:boolean;onChecking(value:boolean):void;checkRef:{current:()=>void}}){
 const {queryContext}=useSession(),{resultId,revision}=useParams(),[params]=useLatestSearchParams(),projects=useProjects();
 const {mode,task,media,since,until,range}=feedFilters(params),project=scope.kind==="project"?scope.project_id:undefined;
 const exact=resultId&&revision?{id:resultId,revision}:undefined,malformed=!!exact&&(!UUID.test(exact.id)||!REVISION.test(exact.revision));
 const [drafts,setDrafts]=useState<{detail:ResultDetail;comment?:string;open:boolean}[]>([]),[arrivals,setArrivals]=useState(false),[checkError,setCheckError]=useState<string|null>(null);
 const key=JSON.stringify([queryContext,scope,resultId,revision,mode,task,media,range,since,until]),restored=useRef(false),active=useRef(true),probe=useRef<AbortController|null>(null);
 const filterParams=()=>{const p=new URLSearchParams({mode,scope:scope.kind,media:["any","image","none"].includes(media)?media:"any",limit:"10"});if(project)p.set("project_id",project);if(task)p.set("task_id",task);if(rangeMs[range])p.set("since_ms",String(Date.now()-rangeMs[range]));else if(range==="custom"){if(since)p.set("since_ms",String(new Date(since).getTime()));if(until)p.set("until_ms",String(new Date(until).getTime()));}return p;};
 const query=useInfiniteQuery({queryKey:scopedKey(queryContext,scope,"result-feed",{resultId,revision,mode,task,media,range,since,until}),initialPageParam:null as string|null,refetchOnWindowFocus:false,refetchOnReconnect:false,refetchOnMount:false,enabled:!malformed,
  queryFn:async({pageParam,signal})=>{const p=filterParams();if(pageParam)p.set("cursor",pageParam);if(exact){const raw=await apiGet<unknown>(`/api/v1/results/${exact.id}/revisions/${exact.revision}${project?`?project_id=${project}`:""}`,signal);if(project&&resultProject(raw)!==project)throw new OutsideScope();return viewScoped(()=>({items:[adaptResultDetail(raw,exact,project)],next_cursor:null,anchor:serverAnchor(raw)}));}const raw=await apiGet<unknown>(`/api/v1/results?${p}`,signal);return viewScoped(()=>({...adaptResultsFeed(raw,scope),anchor:serverAnchor(raw)}));},getNextPageParam:(last,pages)=>!exact&&pages.length<4?last.next_cursor??undefined:undefined});
 const items=query.data?.pages.flatMap(p=>p.items)??[],now=useServerNow(query.data?.pages[0]?.anchor,{tickMs:30_000});
 const projectLabel=(id:string)=>projects.data?.view.find(p=>p.id===id)?.label??`Project ${id.slice(-8)}`;
 useEffect(()=>{const id=params.get("feedback_operation"),result=params.get("feedback_result"),revision=params.get("feedback_revision");if(!id||drafts.some(d=>d.detail.result.id===result&&d.detail.revision.revision===revision))return;const detail=items.find(i=>i.result.id===result&&i.revision.revision===revision);if(detail)openDraft(detail);});
 useEffect(()=>{active.current=true;return()=>{active.current=false;probe.current?.abort();reading.set(key,window.scrollY);if(reading.size>16)reading.delete(reading.keys().next().value!);};},[key]);
 useEffect(()=>{if(query.data&&!restored.current){restored.current=true;const y=reading.get(key);if(y!==undefined)requestAnimationFrame(()=>window.scrollTo(0,y));}},[query.data,key]);
 async function check(){if(checking||exact)return;setChecking(true);setCheckError(null);const controller=new AbortController();probe.current=controller;try{const page=adaptResultsFeed(await apiGet<unknown>(`/api/v1/results?${filterParams()}`,controller.signal),scope);if(active.current)setArrivals(JSON.stringify(page.items.map(i=>[i.result.id,i.revision.revision]))!==JSON.stringify(query.data?.pages[0]?.items.map(i=>[i.result.id,i.revision.revision])));}catch{if(active.current)setCheckError("Could not check for new results.");}finally{if(active.current)setChecking(false);}}
 useEffect(()=>{if(exact)return;const timer=setInterval(()=>{if(document.visibilityState==="visible")void check();},60000);return()=>clearInterval(timer);});
 useEffect(()=>{checkRef.current=()=>void check();});
 // The parent's check control and busy state outlive this feed; detach both when it unmounts.
 useEffect(()=>()=>{checkRef.current=()=>undefined;setChecking(false);},[]);
 function openDraft(detail:ResultDetail,comment?:string){setDrafts(old=>old.some(d=>d.detail.result.id===detail.result.id&&d.detail.revision.revision===detail.revision.revision)?old.map(d=>({...d,open:d.detail.result.id===detail.result.id&&d.detail.revision.revision===detail.revision.revision})):[...old.map(d=>({...d,open:false})),{detail,comment,open:true}]);}
 const panel=(content:ReactNode)=>exact?content:<div role="tabpanel" id={FEED_PANEL} aria-labelledby={tabId(mode)} className={styles.tabpanel}>{content}</div>;
 if(malformed||!query.data||query.isError){
  const neutral=malformed||query.error instanceof OutsideScope||(exact&&query.error instanceof ApiError&&[404,422].includes(query.error.status??0));
  return panel(neutral?<p role="status" className={styles.empty}>{query.error instanceof OutsideScope?"This result is not in the selected project. Choose its project or All projects to open it.":"This item does not exist or is not available to you."}</p>
   :<QueryStatus status={query.isError?"error":"pending"} error={query.error} subject={exact?"item":"collection"} label={exact?"this result":"results"} onRetry={()=>void query.refetch()}/>);
 }
 if(new Set(items.map(i=>i.result.id)).size!==items.length)throw new ContractError("Result snapshot contains duplicate identities");
 return <ResultMediaWindow keys={items.map(i=>resultMediaKey(mediaBinding(i)))}>
  {checkError&&<p role="status">{checkError}</p>}{arrivals&&<ActionButton className={styles.arrivals} onClick={()=>{setArrivals(false);void query.refetch();}}>New results available</ActionButton>}
  {panel(<div className={styles.columns}><div className={styles.feedColumn}>{items.length?<ul className={styles.feed} aria-label="Results feed">{items.map(item=><li key={`${item.result.id}:${item.revision.revision}`}><ResultPost detail={item} now={now} projectLabel={projectLabel(item.result.project_id)} onFeedback={id=>openDraft(item,id)}/></li>)}</ul>:<div className={styles.empty} data-empty-mode={mode}>{exact?"No results in this scope and filter.":EMPTY[mode]}</div>}
   {query.hasNextPage&&<ActionButton disabled={query.isFetchingNextPage} onClick={()=>void query.fetchNextPage()}>Load more</ActionButton>}{query.data.pages.length===4&&query.data.pages.at(-1)?.next_cursor&&<p>Showing 40 results. Narrow the filters to read more.</p>}
  </div></div>)}
  {drafts.map(draft=><RetainedDraft key={`${draft.detail.result.id}:${draft.detail.revision.revision}`} draft={draft} onClose={()=>setDrafts(old=>old.map(d=>d===draft?{...d,open:false}:d))}/>)}
 </ResultMediaWindow>;
}
type Filters={mode:string;media:string;range:string;task:string;since:string;until:string};
function FeedToolbar({exact,scope,projects,checking,onScope,onCheck,onChange,...f}:Filters&{exact:boolean;scope:Scope;projects:readonly {id:string;label:string}[];checking:boolean;onScope(scope:Scope):void;onCheck():void;onChange(changes:Partial<Record<"mode"|"media"|"range"|"task"|"since"|"until",string>>):void}){
 const [open,setOpen]=useState(false),[range,setRange]=useState(f.range),from=useRef<HTMLInputElement>(null),bar=useRef<HTMLDivElement>(null),active=(f.task?1:0)+(f.range==="custom"&&(f.since||f.until)?1:0);
 useEffect(()=>{if(open&&range==="custom")from.current?.focus();},[open,range]);
 // The toolbar outlives filter changes, so follow the URL when it changes elsewhere (Back, links).
 useEffect(()=>{setRange(f.range);},[f.range]);
 function pickRange(value:string){setRange(value);if(value==="custom")setOpen(true);else onChange({range:value,since:"",until:""});}
 // ARIA tabs (RA-07): one tab stop; arrows, Home and End move between modes and select them.
 function tabKeys(e:KeyboardEvent<HTMLDivElement>){
  const at=modes.findIndex(([value])=>value===f.mode),last=modes.length-1;
  const next=e.key==="ArrowRight"?(at+1)%modes.length:e.key==="ArrowLeft"?(at+last)%modes.length:e.key==="Home"?0:e.key==="End"?last:null;
  if(next===null)return;e.preventDefault();const [value]=modes[next]!;bar.current?.querySelector<HTMLElement>(`#${tabId(value)}`)?.focus();onChange({mode:value});
 }
 const backSearch = new URLSearchParams(scopeSearch(scope));
 backSearch.set("tab", "attempts");
 return <><div ref={bar} className={styles.toolbar}>
  {exact?<Link className={styles.back} to={{pathname:"/results",search:`?${backSearch}`}}>Back to results</Link>:<div role="tablist" aria-label="Result feed mode" className={styles.tabs} onKeyDown={tabKeys}>{modes.map(([value,label])=><button key={value} id={tabId(value)} type="button" role="tab" aria-selected={f.mode===value} aria-controls={FEED_PANEL} tabIndex={f.mode===value?0:-1} onClick={()=>{if(f.mode!==value)onChange({mode:value});}}>{label}</button>)}</div>}
  <div className={styles.controls}><ScopePicker className={styles.picker} scope={scope} onChange={onScope} projects={projects}/>
   {!exact&&<><select className={styles.media} aria-label="Media type" value={f.media} onChange={e=>onChange({media:e.target.value==="any"?"":e.target.value})}>{medias.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
   <select className={styles.time} aria-label="Time range" value={range} onChange={e=>pickRange(e.target.value)}>{ranges.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
   <button type="button" className={`${styles.control} ${styles.more}`} aria-expanded={open} aria-controls="results-more-filters" onClick={()=>{setOpen(!open);if(open)setRange(f.range);}}><Icon icon={SlidersHorizontal} size={18}/><span className={styles.moreLabel}>More filters</span>{active>0&&<span className={styles.count}>{active}<span className="visually-hidden"> active</span></span>}</button>
   <button type="button" className={`${styles.control} ${styles.check}`} title="Check for new results" disabled={checking} onClick={onCheck}><Icon icon={RefreshCw} size={18}/><span className="visually-hidden">Check for new results</span></button></>}
  </div></div>
  {!exact&&open&&<form id="results-more-filters" className={styles.filters} aria-label="More filters" onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget),since=String(data.get("since")??""),until=String(data.get("until")??"");const custom=!!(since||until);if(range==="custom"&&!custom)setRange("any");onChange({task:String(data.get("task")??"").trim(),range:custom?"custom":range==="custom"?"any":range,since:custom?since:"",until:custom?until:""});setOpen(false);}}>
   <label>Task ID<input name="task" defaultValue={f.task}/></label><label>Submitted from<input ref={from} type="datetime-local" name="since" defaultValue={f.since}/></label><label>Submitted through<input type="datetime-local" name="until" defaultValue={f.until}/></label><ActionButton type="submit">Apply filters</ActionButton>
  </form>}</>;
}
const FEED_PANEL="results-feed-panel",tabId=(mode:string)=>`results-tab-${mode}`;
function RetainedDraft({draft,onClose}:{draft:{detail:ResultDetail;comment?:string;open:boolean};onClose():void}){const comments=useComments(draft.detail);return <FeedbackDraft detail={draft.detail} comments={comments.data?.pages.flatMap(p=>p.items)??[]} initial={draft.comment} open={draft.open} onClose={onClose} onRefresh={async()=>{const next=await comments.refetch();if(next.error)throw next.error;return next.data?.pages.flatMap(p=>p.items)??[];}}/>;}
function resultProject(raw:unknown){const data=(raw as {data?:{result?:{project_id?:unknown}}})?.data;return data?.result?.project_id;}
function serverAnchor(raw:unknown){const time=(raw as {server_time?:unknown}).server_time;return typeof time==="string"?{serverTime:time,receivedAt:performance.now()}:undefined;}
/** Keep each discussion and its focus return attached to the exact post. */
function ResultPost({detail,now,projectLabel,onFeedback}:{detail:ResultDetail;now:string|null;projectLabel:string;onFeedback(id?:string):void}){
 const [open,setOpen]=useState(false),comments=useComments(detail),focus=useReturnFocus();
 return <ResultCard detail={detail} now={now} projectLabel={projectLabel} selected={open} openComments={()=>{focus.remember();setOpen(value=>!value);}}>
  <div id={`result-comments-${detail.result.id}`} hidden={!open}>
   <ResultDiscussion detail={detail} query={comments} onClose={()=>{setOpen(false);focus.restore(document.getElementById(`result-comments-trigger-${detail.result.id}`));}} onFeedback={onFeedback}/>
  </div>
 </ResultCard>;
}

function capReason(cap:{enabled:boolean;reason?:string}){return cap.reason??"";}
