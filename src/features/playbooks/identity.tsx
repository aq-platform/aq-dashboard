import { useMemo, type ReactNode } from "react";
import { sha256 } from "../../app/insecureContext";
import { useProjects } from "../../app/useProjects";
import type { Run } from "../../api/adapters/playbooks";
import { DetailList } from "../../components/layout/Workspace";
import { humanize } from "./RunTimeline";
import type { PlaybookNode } from "./scopedContracts";
import { useScopedRead } from "./scopedData";
import styles from "./Playbooks.module.css";

/** `sha256:a81c9e…` → `a81c9e` (reference 06): a display label only; the full value stays in `title` and under Technical identity. */
export function shortDigest(digest: string) {
  const hex = digest.includes(":") ? digest.slice(digest.indexOf(":") + 1) : digest;
  return hex.slice(0, 6) || digest;
}

/**
 * Playbook names by the digest a project binding ends with. The server hashes the source's own binding:
 * `aq.<id>` for the playbooks AQ ships, the bare id for the ones created in the library.
 */
export function playbookDigests(playbooks: readonly { id: string; name: string }[]) {
  const hex = (text: string) => Array.from(sha256(new TextEncoder().encode(text)), byte => byte.toString(16).padStart(2, "0")).join("");
  return new Map(playbooks.flatMap(({ id, name }) => [[hex(`aq.${id}`), name], [hex(id), name]] as const));
}

/** `project.<project ID>.<digest>` → `delivery.judge · aq-server`; an unknown playbook keeps its short digest, any other binding its full name. */
export function bindingName(binding: string, projects: readonly { id: string; label: string }[] = [], playbooks: ReadonlyMap<string, string> = new Map()) {
  const [, id, digest] = /^project\.([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(binding) ?? [];
  if (!digest) return binding;
  const project = projects.find(p => p.id === id)?.label, playbook = playbooks.get(digest);
  if (playbook) return project ? `${playbook} · ${project}` : playbook;
  return project ? `${project} · ${shortDigest(digest)}` : binding;
}

export function useBindingName() {
  const projects = useProjects().data?.view;
  const items = useScopedRead<{ items: PlaybookNode[] }>("/").data?.items;
  const playbooks = useMemo(() => playbookDigests(items ?? []), [items]);
  return (binding: string) => bindingName(binding, projects, playbooks);
}

/** A run is named by its playbook; its entry point is the name only when the server doesn't send the playbook. */
export function useRunName() {
  const name = useBindingName();
  return (run: Run) => run.definition ? name(run.definition) : humanize(run.entry);
}

export function shortRunId(id: string) {
  const digest = /^(event-)?sha256:[0-9a-f]{64}$/.exec(id);
  if (digest) return `${digest[1] ? "event" : "sha256"}:${shortDigest(id)}…`;
  return id.replace(/^(.*-)0+(?=\d+$)/, "$1");
}

/** A short digest with its full value available on hover; never the only place the full value appears. */
export function Digest({ value }: { value: string }) {
  return <span className={styles.pin} title={value}>{shortDigest(value)}</span>;
}

/** Full digests, pins and exact times disclosed on demand (docs/specs/0002: technical identities grouped under details). */
export function TechnicalIdentity({ children, className }: { children: ReactNode; className?: string }) {
  return <details className={className ? `${styles.technical} ${className}` : styles.technical}>
    <summary>Technical identity</summary>
    <DetailList className={styles.definitionFacts}>{children}</DetailList>
  </details>;
}
