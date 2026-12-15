import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { PlaybookNode } from "./scopedContracts";
import { compilationStatus } from "./scopedContracts";
import styles from "./ScopedLibrary.module.css";

type Branch = { id: string; label: string; node?: PlaybookNode; children: Branch[] };
export function ScopedTree({ nodes, project, projects, selected, onSelect }: {
  nodes: PlaybookNode[]; project: string | null; projects: { id: string; label: string }[];
  selected?: string; onSelect(id: string): void;
}) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [focused, setFocused] = useState<string>();
  const refs = useRef(new Map<string, HTMLDivElement>());
  useEffect(() => {
    const ancestors = new Set<string>();
    let node = nodes.find(node => node.id === selected);
    if (node) ancestors.add(node.scope.kind === "server" ? "group:server" : `group:${node.scope.project_id}`);
    while (node?.parent_id && !ancestors.has(node.parent_id)) {
      ancestors.add(node.parent_id);
      node = nodes.find(candidate => candidate.id === node?.parent_id);
    }
    setClosed(previous => [...ancestors].some(id => previous.has(id)) ? new Set([...previous].filter(id => !ancestors.has(id))) : previous);
  }, [selected, nodes]);
  const children = (parent: string | null, items: PlaybookNode[]): Branch[] => items.filter(n => n.parent_id === parent).map(node => ({
    id: node.id, label: node.name, node, children: children(node.id, items),
  }));
  const projectIds = project ? [project] : [...new Set(nodes.flatMap(n => n.scope.kind === "project" ? [n.scope.project_id] : []))];
  const server: Branch = { id: "group:server", label: "Server", children: children(null, nodes.filter(n => n.scope.kind === "server")) };
  const groups = projectIds.map(id => ({ id: `group:${id}`, label: projects.find(p => p.id === id)?.label ?? id,
    children: children(null, nodes.filter(n => n.scope.kind === "project" && n.scope.project_id === id)),
  }));
  const roots: Branch[] = project ? [...groups, server] : [server, ...groups];
  const visible: { branch: Branch; parent?: string }[] = [];
  function flatten(items: Branch[], parent?: string) {
    for (const branch of items) { visible.push({ branch, parent }); if (!closed.has(branch.id)) flatten(branch.children, branch.id); }
  }
  flatten(roots);
  const tabStop = visible.some(v => v.branch.id === focused) ? focused : visible.some(v => v.branch.id === selected) ? selected : roots[0]?.id;
  function toggle(id: string, collapse: boolean) { setClosed(previous => { const next = new Set(previous); if (collapse) next.add(id); else next.delete(id); return next; }); }
  function key(event: KeyboardEvent, branch: Branch) {
    const index = visible.findIndex(v => v.branch.id === branch.id);
    let target: string | undefined;
    switch (event.key) {
      case "ArrowDown": target = visible[Math.min(index + 1, visible.length - 1)]?.branch.id; break;
      case "ArrowUp": target = visible[Math.max(index - 1, 0)]?.branch.id; break;
      case "Home": target = visible[0]?.branch.id; break;
      case "End": target = visible.at(-1)?.branch.id; break;
      case "ArrowRight": if (closed.has(branch.id)) toggle(branch.id, false); else target = branch.children[0]?.id; break;
      case "ArrowLeft": if (branch.children.length && !closed.has(branch.id)) toggle(branch.id, true); else target = visible[index]?.parent; break;
      case "Enter": case " ": if (branch.node) onSelect(branch.id); else toggle(branch.id, !closed.has(branch.id)); break;
      default: return;
    }
    event.preventDefault(); event.stopPropagation();
    if (target) { setFocused(target); refs.current.get(target)?.focus(); }
  }
  function render(items: Branch[]) {
    return items.map(branch => {
      // Own the nested group without including its entire subtree in the
      // accessible name of the parent row.
      const expanded = branch.children.length ? !closed.has(branch.id) : undefined;
      const group = expanded ? `playbook-children-${encodeURIComponent(branch.id)}` : undefined;
      const status = branch.node && compilationStatus[branch.node.status];
      const count = branch.node?.parent_id ? ` · ${branch.node.differing_cases} differing cases` : "";
      return <li key={branch.id} role="none">
        <div role="treeitem" aria-label={status ? `${branch.label} ${status}${count}` : branch.label}
          aria-selected={branch.node ? selected === branch.id : undefined} aria-expanded={expanded} aria-owns={group}
          tabIndex={tabStop === branch.id ? 0 : -1} ref={el => { if (el) refs.current.set(branch.id, el); else refs.current.delete(branch.id); }}
          onFocus={() => setFocused(branch.id)} onKeyDown={event => key(event, branch)}>
          <div className={styles.treeRow} onClick={() => { setFocused(branch.id); refs.current.get(branch.id)?.focus(); if (branch.node) onSelect(branch.id); else toggle(branch.id, !closed.has(branch.id)); }}>
            <strong>{branch.label}</strong>{" "}
            {status && <small>{status}{count}</small>}
          </div>
        </div>
        {group && <ul role="group" id={group}>{render(branch.children)}</ul>}
      </li>;
    });
  }
  return <ul role="tree" aria-label="Scoped playbooks" className={styles.tree}>{render(roots)}</ul>;
}
