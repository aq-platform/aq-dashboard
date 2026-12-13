import { Link } from "react-router";
import styles from "./ScopedLibrary.module.css";

export type CallHop = { playbook: string; name: string; step: string; title: string };
export function readCallTrail(search: URLSearchParams): CallHop[] {
  try {
    const value: unknown = JSON.parse(search.get("callTrail") ?? "[]");
    return Array.isArray(value) && value.every(hop => hop && [hop.playbook, hop.name, hop.step, hop.title].every(field => typeof field === "string")) ? value : [];
  } catch { return []; }
}
export function withCallTrail(search: URLSearchParams, trail: CallHop[]) {
  if (trail.length) search.set("callTrail", JSON.stringify(trail));
  else search.delete("callTrail");
  return search;
}
export function CallTrail({ trail, name, link }: { trail: CallHop[]; name: string; link: (hop: CallHop, index: number, step?: string) => string }) {
  if (!trail.length) return null;
  return <nav aria-label="Playbook call trail" className={styles.callTrail}>
    {trail.map((hop, index) => <span key={index}><Link to={link(hop, index)}>{hop.name}</Link>{" > "}<Link to={link(hop, index, hop.step)}>step "{hop.title}"</Link>{" > "}</span>)}
    <span aria-current="page">{name}</span>
  </nav>;
}
