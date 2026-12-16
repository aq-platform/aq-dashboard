# Gantt load, task listing and "Load more tasks": profile and fixes (2026-12-16)

Task `dbb81e6f-621f-4199-9d9c-210d33bc75b8`. This is a dashboard-side profile. The sandbox had no AQ
daemon, database or browser. The timings below come from a simulated AQ server on a virtual clock
(Vitest fake timers). They count sequential round trips; they are not browser measurements. The
browser handoff at the end lists the steps that collect the end-to-end numbers.

## Where the time goes (baseline, `main` at `baeaa69d`)

| View | Requests per action | Shape | Dominant cost |
|---|---|---|---|
| Gantt, first load of a project | 4 list pages + 1 cross-project read + **1 `/graph` read per unfinished task** (100) | Fully serial: list, then cross edges, then each neighborhood after the previous one | 105 sequential round trips (N+1) |
| Gantt, "Load more tasks" | 4 more list pages + cross read + **all 200 neighborhoods again** | Fully serial; only the list pages continue from the smaller batch | 205 sequential round trips |
| Gantt, all projects (4 loaded) | 4 × 105 | One serial scan per project, so 4 run at once | AQ runs 4 human Graph reads at a time (`contracts/live/human-graph/README.md`), so the server pool already bounds this view |
| Gantt, every 20 s poll | the full scan again | as above | Repeats the same requests and keeps AQ's 4-slot pool busy |
| Gantt canvas render | every row (Link + spans) and every edge re-render on each hover, focus, horizontal scroll and poll | not memoized | ~1 s per hover for 800 tasks in jsdom (see below) |
| Project task List, default Open state | `/tasks?limit=25`; up to 4 source pages **serially** per load until an open task appears | Client-side state filter; the endpoint has no `state` parameter | Server list latency × pages read; every item carries the full `body` (up to 256 KiB) |
| All-project List and its Load more | 1 `/api/human/work/tasks` read per state stream (2 for Open) | Parallel streams; client work is a merge and sort of ≤ 64 rows per page | Server-side (AQ → Graph `POST /v1/task-list`); nothing significant on the client |

The task List paths add very little client cost: one request per Load more, and at most 100
rendered rows. When they take seconds, the time is spent on the server (list query and payload). Two
dashboard effects add to it. A Gantt that is open keeps AQ's four Graph slots busy (see "polls"
above). The project Open list reads closed history page by page.

## Changes (dashboard)

1. **Bounded concurrent neighborhood reads** (`ganttData.ts`). Each project's queued seeds are
   requested at once through one FIFO limiter shared by all loaded projects
   (`GANTT_GRAPH_CONCURRENCY = 4`, matching AQ's four running human Graph requests, so the Gantt does
   not fill AQ's queue and get 503s). Results are still applied in queue order, so the outcome is the
   same as the serial scan whatever the response order (tested).
2. **List and cross-project edges read concurrently.** The cross-project read does not depend on
   the task list.
3. **"Load more tasks" reuses the smaller batch's neighborhoods.** The list continuation now carries
   the neighborhoods already read, so a larger batch reads only the tasks it adds. Like the list
   pages, they are reused only for that first continued read. Later polls re-read everything, and a
   list restart (expired cursor, binding drift) reuses nothing.
4. **Leftover reads are cancelled.** If a scan fails or ends early, its in-flight reads are aborted.
5. **Canvas re-renders** (`GanttCanvas.tsx`, `DependencyGantt.tsx`). Task rows and dependency paths
   are memoized components. Connection titles and row order are memoized per layout. The layout and
   link target are kept while the snapshots stay the same. Hover, focus and scroll now re-render
   only the rows whose highlight changes. The markup is unchanged.

## Before / after (same simulated dataset)

Dataset: projects of 250 active tasks in chains of 5 (`blocks` edges), no cross-project edges. One
batch = 100 tasks. Model A: 50 ms per request. Model B: 30 ms network + 20 ms service behind an AQ
pool of 4.

| Measurement | Baseline | Change | Speed-up |
|---|---|---|---|
| Single-project Gantt, first batch (A and B) | 5250 ms, 105 req | 1450 ms, 105 req | 3.6× |
| Gantt "Load more tasks" (batch 2), A and B | 10250 ms, 205 req | 1450 ms, 105 req | 7.1× |
| All projects (4): first project's tracks | 5250 ms | 1450 ms (A), 1470 ms (B) | 3.6× |
| All projects (4): all tracks | 5250 ms | 5200 ms (A), 5220 ms (B) | ~1× (AQ pool-bound) |
| Canvas hover re-render, 800 tasks / 640 edges (jsdom, wall clock) | 968 ms | 33–109 ms | ~9–29× |
| `layoutGantt`, 4 × 200 tasks (Node) | 10 ms | 10 ms | not a bottleneck |

`src/features/work/gantt/ganttData.test.ts` keeps the regression bounds. It fails if a scan becomes
serial again (> 30 round trips for a batch), if Load more re-reads earlier neighborhoods, if the
4-read bound is exceeded across projects, or if the result depends on response order.

To reproduce the baseline column, copy `main`'s `ganttData.ts` beside the test as
`ganttData.baseline.ts` and add `export { readGantt };`. Then run the same `measured(...)` scenarios
against it with `node scripts/test.mjs <file>`.

## Remaining floor and what 10× needs (aq-server)

The Gantt is bound by one `/graph` request per unfinished task, and AQ serves four at a time. The
dashboard cannot remove these requests safely. The neighborhood is depth 1, and a task with no edges
still has to be read to learn that it has none. The 10× target needs server changes, which belong
in a linked aq-server task:

1. **A project-wide dependency read**, for example
   `GET /api/human/projects/{p}/task-dependencies?cursor=`. It would return the live `blocks` edges
   between the project's tasks in pages, like the existing `cross-project-dependencies` read. A
   batch would then take 4 list pages and about 2 edge pages, roughly 6 round trips instead of
   105: about 17× for the first load and about 30× for Load more. The all-projects view would no
   longer saturate AQ's pool.
2. **A `state` filter on `/api/human/projects/{p}/tasks`**, so the Open list does not read closed
   history page by page.
3. **A summary projection for list and graph reads**, without `body`, `acceptance_criteria` or
   `provenance`. The Gantt and the List use only titles, states, labels and versions. Today each
   neighborhood returns full bodies for up to 64 nodes.
4. **Server timings and query plans** for `/api/human/work/tasks` (Graph `POST /v1/task-list`) and the
   project list. They could not be taken here.

## Browser verification handoff

On an AQ installation with a disposable project of at least 250 active tasks in `blocks` chains:

1. Serve `main` and then this branch (`pnpm build`; `AQ_DASHBOARD_DIR=…/dist`), or use
   `AQ_DAEMON_URL=… pnpm dev`.
2. Open Chrome DevTools → Network (disable cache) and Performance.
3. Record each of the following:
   - `/work?view=gantt&scope=project:<id>`: the time until the first bar renders and the number of
     `/graph` requests.
   - The same page's "Load more tasks" row: the time until the button leaves "Loading tasks…".
   - `/work?view=gantt` (all projects): the time to the first and last project tracks.
   - `/work?view=list&scope=project:<id>` and `/work?view=list`: the first rows and "Load more tasks".
4. Record payload sizes for one `/tasks` page and one `/graph` response, and the server time
   (`Server-Timing` or the AQ logs).

### Functional regression found in browser verification, and the fix

The owner ran `tests/work-gantt.spec.ts` on PR #235 (4fc7b45d). Result: parent 10/10, patch 9/10.
The failing test was "All projects loads further projects". It saw three or seven tracks instead of
four, or the "Showing 4 of 7 projects" message was missing. Cause: the concurrent reads deliver the
first four projects one at a time. While only some had arrived, the short tracks left the
"Load more projects" button in view, and `LoadMoreProjects` kept that observation. When the last
project settled the tracks, the stale observation loaded the next batch before the observer could
report that the button had left the viewport. Fix: the button is observed only while the loaded
projects are settled, and the observation restarts for each batch, so only a fresh observation of the
settled layout loads more. `src/features/work/gantt/LoadMoreProjects.test.tsx` covers this. It fails
on the previous component (`load` called on settle) and passes with the fix. The Playwright spec was
not re-run here because this sandbox has no browser. Re-run command:
`PLAYWRIGHT_BROWSERS_PATH=/opt/aq-browser/browsers pnpm exec playwright test tests/work-gantt.spec.ts --project chromium --workers=1`
(and `tests/work-gantt.spec.ts:275 --repeat-each=3`).
