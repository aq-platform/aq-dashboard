import { ganttTaskPriority, type GanttProject, type GanttDependency, type GanttSnapshot, type GanttTask } from "./ganttData";

type Track = GanttTask & { key: string; project: string; external: { incoming: string[]; outgoing: string[] } };
export type PositionedTask = Track & { kind: "task"; row: number; start: number; span: number };
type PositionedEdge = { id: string; source: PositionedTask; target: PositionedTask };
/** `note` says why a shown project has no tracks, so a project is never silently omitted. */
type ProjectRow = { kind: "project"; id: string; title: string; row: number; note?: string; expanded?: boolean };
export type ProjectTrackState = { project: GanttProject; expanded: boolean; note?: string };
/** The end of a project's tracks while its task list has more to load. */
export type MoreTasksRow = { kind: "more"; id: string; title: string; row: number; read: number };

// Keep unestimated tasks and their dependencies visible with a distinct,
// explicitly labelled one-point placeholder.
const span = (task: GanttTask) => task.storyPoints ?? 1;
const order = (a: GanttTask, b: GanttTask) => ganttTaskPriority(a.status) - ganttTaskPriority(b.status) || a.id.localeCompare(b.id);

const keyOf = (project: string, id: string) => `${project}/${id}`;

/** Schedule once across all loaded projects. The same edge can be read from either
 * endpoint. Project-qualified keys keep independent workspaces distinct. */
function trackGraph(projects: GanttSnapshot[]) {
  const tasks: Track[] = projects.flatMap(({ project, tasks }) => tasks.map(task => ({
    ...task, key: keyOf(project.id, task.id), project: project.id, external: { incoming: [], outgoing: [] },
  })));
  const byId = new Map(tasks.map(task => [task.key, task]));
  const incoming = new Map(tasks.map(task => [task.key, new Set<string>()]));
  const outgoing = new Map(tasks.map(task => [task.key, new Set<string>()]));
  const edges = new Map<string, GanttDependency>();
  function connect(id: string, source: string, target: string) {
    if (!byId.has(source) || !byId.has(target) || edges.has(id)) return;
    incoming.get(target)!.add(source);
    outgoing.get(source)!.add(target);
    edges.set(id, { id, source, target });
  }
  for (const { project, dependencies, cross } of projects) {
    for (const edge of dependencies) {
      connect(keyOf(project.id, edge.id), keyOf(project.id, edge.source), keyOf(project.id, edge.target));
    }
    for (const { task_id, edge_id, direction, satisfied, other } of cross ?? []) {
      const task = byId.get(keyOf(project.id, task_id));
      if (!task || satisfied) continue;
      const remote = other && keyOf(other.project_id, other.task_id);
      if (!remote || !other.enabled || !byId.has(remote)) {
        const name = other ? `${other.project_name} · ${other.title}` : "unavailable task in another project";
        task.external[direction].push(name);
      } else if (direction === "incoming") connect(edge_id, remote, task.key);
      else connect(edge_id, task.key, remote);
    }
  }
  return { tasks, incoming, outgoing, byId, edges };
}

type TrackGraph = ReturnType<typeof trackGraph>;

function schedule(graph: TrackGraph) {
  const { incoming, outgoing, byId } = graph;
  const starts = new Map<string, number>();
  const tracks = new Map<string, number>();
  const remaining = new Map([...incoming].map(([id, sources]) => [id, sources.size]));
  const roots = graph.tasks.filter(task => !remaining.get(task.key)).sort(order).map(task => task.key);
  const queue = [...roots];
  roots.forEach((id, index) => {
    starts.set(id, 0);
    tracks.set(id, index);
  });
  for (const id of queue) {
    for (const target of outgoing.get(id)!) {
      starts.set(target, Math.max(starts.get(target) ?? 0, starts.get(id)! + span(byId.get(id)!)));
      tracks.set(target, Math.max(tracks.get(target) ?? 0, tracks.get(id)!));
      const count = remaining.get(target)! - 1;
      remaining.set(target, count);
      if (!count) queue.push(target);
    }
  }
  // Order each track by starting point so fork siblings stay together and joins sit
  // below all of their prerequisites, including prerequisites on earlier tracks.
  const visited = new Set(queue);
  queue.sort((a, b) => tracks.get(a)! - tracks.get(b)! || starts.get(a)! - starts.get(b)! || order(byId.get(a)!, byId.get(b)!));
  return { starts, queue, visited };
}

function connectedMatches(graph: TrackGraph, search: string) {
  const { incoming, outgoing } = graph;
  const matches = new Set(graph.tasks.filter(task => task.searchMatch ?? task.title.toLowerCase().includes(search)).map(task => task.key));
  // Search retains the connected tracks so a match never loses the context of its prerequisites.
  const included = [...matches];
  for (const id of included) {
    for (const neighbor of [...incoming.get(id)!, ...outgoing.get(id)!]) {
      if (matches.has(neighbor)) continue;
      matches.add(neighbor);
      included.push(neighbor);
    }
  }
  return matches;
}

function emptyNote(project: GanttSnapshot, search: string, shown: string) {
  const scope = project.continuation ? ` in the first ${project.read} tasks read` : "";
  return search ? `No matching tasks${scope}` : `No ${shown} tasks${scope}`;
}

class Timeline {
  readonly tasks: PositionedTask[] = [];
  readonly edges: PositionedEdge[] = [];
  readonly groups: ProjectRow[] = [];
  readonly more: MoreTasksRow[] = [];
  rowCount = 0;
  totalPoints = 1;
  unresolved = false;

<<<<<<< HEAD
  append(project: GanttSnapshot, grouped: boolean, search: string, matches: Track[], starts: Map<string, number>, group?: ProjectTrackState) {
=======
  append(project: GanttSnapshot, grouped: boolean, search: string, matches: Track[], starts: Map<string, number>, shown: string) {
>>>>>>> refs/remotes/central/main
    const more = Boolean(project.continuation);
    // Supplied project controls stay visible even when a search has no matches.
    if (!group && !matches.length && (search || !grouped) && !more) return;
    if (grouped) {
<<<<<<< HEAD
      const note = group?.expanded === false ? undefined : group?.note ?? (matches.length ? undefined : emptyNote(project, search));
      this.groups.push({ kind: "project", id: project.project.id, title: project.project.label, row: this.rowCount++, note, expanded: group?.expanded });
=======
      const note = matches.length ? undefined : emptyNote(project, search, shown);
      this.groups.push({ kind: "project", id: project.project.id, title: project.project.label, row: this.rowCount++, note });
>>>>>>> refs/remotes/central/main
    }
    for (const item of matches) {
      const length = span(item), start = starts.get(item.key) ?? 0;
      this.totalPoints = Math.max(this.totalPoints, start + length);
      this.tasks.push({ ...item, kind: "task", row: this.rowCount++, start, span: length });
    }
    if (more) this.more.push({ kind: "more", id: project.project.id, title: project.project.label, row: this.rowCount++, read: project.read });
  }

  addEdges(edges: Iterable<GanttDependency>) {
    const positioned = new Map(this.tasks.map(task => [task.key, task]));
    for (const { id, source, target } of edges) {
      const from = positioned.get(source), to = positioned.get(target);
      if (from && to) this.edges.push({ id, source: from, target: to });
    }
  }
}

<<<<<<< HEAD
export function layoutGantt(projects: GanttSnapshot[], grouped: boolean, search: string, projectRows?: ProjectTrackState[]) {
=======
/** Expanded Overview prioritizes running rows. Work keeps its readiness order. */
export function layoutGantt(projects: GanttSnapshot[], grouped: boolean, search: string, view: "work" | "running" | "overview" = "work") {
>>>>>>> refs/remotes/central/main
  const timeline = new Timeline();
  const graph = trackGraph(projects);
  const { starts, queue, visited } = schedule(graph);
  const matches = connectedMatches(graph, search);
  const rows = new Map(projects.map(p => [p.project.id, [] as Track[]]));
  for (const id of matches) {
    if (!visited.has(id)) {
      timeline.unresolved = true;
      queue.push(id);
    }
  }
  for (const id of queue) {
    const task = graph.byId.get(id)!;
    if (matches.has(id)) rows.get(task.project)!.push(task);
  }
<<<<<<< HEAD
  const displayed = projectRows ?? projects.map(project => ({ project: project.project, expanded: true }));
  for (const group of displayed) {
    const snapshot = projects.find(item => item.project.id === group.project.id) ?? {
      project: group.project, tasks: [], dependencies: [], partial: false, read: 0, continuation: null,
    };
    timeline.append(snapshot, grouped, search, rows.get(group.project.id)?.sort(order) ?? [], starts, projectRows ? group : undefined);
  }
=======
  const rowOrder = view === "overview"
    ? (a: Track, b: Track) => Number(b.status === "running") - Number(a.status === "running") || order(a, b)
    : order;
  for (const project of projects) timeline.append(project, grouped, search, rows.get(project.project.id)!.sort(rowOrder), starts,
    view === "running" ? "running" : "unfinished");
>>>>>>> refs/remotes/central/main
  timeline.addEdges(graph.edges.values());
  const { tasks, edges, groups, more, rowCount, totalPoints, unresolved } = timeline;
  return { tasks, edges, groups, more, rowCount, totalPoints, unresolved };
}

export type GanttLayout = ReturnType<typeof layoutGantt>;
