import type { Value } from "../../api/adapters/scopedPlaybookGraph";
import { ShapeView, StepLink } from "./ScopedStepInspector";
import styles from "./WorkflowGraph.module.css";

export function valueSteps(value: Value | undefined): Set<string> {
  return new Set(value ? [...value.written_by, ...value.read_by.map(reader => reader.step_id)] : []);
}
export function RunValues({ values, selected, onSelect, onNavigate }: {
  values: Value[]; selected: string | null; onSelect: (name: string | null) => void; onNavigate: (id: string) => void;
}) {
  return <section className={styles.values} aria-label="Values in this run"><h3>Values in this run</h3>
    <div className={styles.tableScroll} role="region" aria-label="Run values table" tabIndex={0}><table><thead><tr><th scope="col">Name</th><th scope="col">Written by</th><th scope="col">Read by</th><th scope="col">Shape</th></tr></thead><tbody>
      {values.map(value => <tr key={value.name}><th scope="row"><button className={styles.relatedStep} type="button" aria-pressed={selected === value.name} onClick={() => onSelect(selected === value.name ? null : value.name)}>{value.name}</button></th>
        <td>{value.written_by.length ? value.written_by.map(id => <StepLink key={id} id={id} onNavigate={onNavigate} />) : "Run input"}</td>
        <td><ul>{value.read_by.map((reader, i) => <li key={i}><StepLink id={reader.step_id} onNavigate={onNavigate} /> at <code>{reader.path}</code></li>)}</ul></td><td><ShapeView value={value.shape} /></td></tr>)}
    </tbody></table></div>
  </section>;
}
