import type { ReactNode } from "react";
import { DetailList } from "../../components/layout/Workspace";
import styles from "./Playbooks.module.css";

/** `sha256:a81c9e…` → `a81c9e` (reference 06): a display label only; the full value stays in `title` and under Technical identity. */
export function shortDigest(digest: string) {
  const hex = digest.includes(":") ? digest.slice(digest.indexOf(":") + 1) : digest;
  return hex.slice(0, 6) || digest;
}

/** `project.<project ID>.<digest>` → `aq-server · 797bec`; any other binding, or a project not in the list, keeps its full name. */
export function bindingName(binding: string, projects: readonly { id: string; label: string }[] = []) {
  const [, id, digest] = /^project\.([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(binding) ?? [];
  const project = projects.find(p => p.id === id);
  return project && digest ? `${project.label} · ${shortDigest(digest)}` : binding;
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
