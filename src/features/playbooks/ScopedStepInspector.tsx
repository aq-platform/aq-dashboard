import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { Link } from "react-router";
import Markdown from "react-markdown";
import { X } from "lucide-react";
import type { Chain, Field, Formula, ScopedStep, Value } from "../../api/adapters/scopedPlaybookGraph";
import { ActionButton } from "../../components/layout/Workspace";
import styles from "./WorkflowGraph.module.css";

type Navigate = { onNavigate: (id: string) => void };
export function StepLink({ id, onNavigate }: { id: string } & Navigate) {
  return <button type="button" className={styles.relatedStep} onClick={() => onNavigate(id)}>{id}</button>;
}
export function ShapeView({ value }: { value: unknown }) {
  return <pre className={styles.json}>{JSON.stringify(value, null, 2) ?? "null"}</pre>;
}
function Fact({ name, label, children }: { name: string; label: string; children: ReactNode }) {
  return <section className={styles.detailSection} data-detail-field={name}><h4>{label}</h4>{children}</section>;
}
function Literal({ value }: { value: unknown }) {
  return <ShapeView value={value} />;
}
function FormulaView({ formula, onNavigate }: { formula: Formula } & Navigate) {
  return <div><code className={styles.formula}>{formula.text}</code>
    <ul>{formula.refs.map((ref, i) => <li key={i}><code>{ref.name}</code>{" — "}{ref.written_by === null ? "Run input" : <>Written by <StepLink id={ref.written_by} onNavigate={onNavigate} /></>}</li>)}</ul>
    <ul>{formula.names.map((name, i) => <li key={i}><code>{name.id}</code>{" — "}{name.name}</li>)}</ul>
  </div>;
}
function Fields({ fields, onNavigate }: { fields: Field[] } & Navigate) {
  return fields.length ? <ul>{fields.map((field, i) => <li key={i}><strong>{field.name}</strong>
    <FormulaView formula={field.formula} onNavigate={onNavigate} />
    <p>Required type{field.required === null ? ": unspecified" : ":"}</p>{field.required !== null && <ShapeView value={field.required} />}
  </li>)}</ul> : <p>No input fields.</p>;
}
function Writes({ bind, values, onNavigate }: { bind: string | null; values: Value[] } & Navigate) {
  const value = values.find(value => value.name === bind);
  return <Fact name="bind" label="Writes">{bind === null ? <p>No stored value.</p> : <><code>{bind}</code>
    {value ? <><ShapeView value={value.shape} /><p>Read by</p><ul>{value.read_by.map((reader, i) => <li key={i}><StepLink id={reader.step_id} onNavigate={onNavigate} /> at <code>{reader.path}</code></li>)}</ul></> : <p>Shape and readers unavailable.</p>}
  </>}</Fact>;
}
function Invoke({ step, values, onNavigate }: Props & { step: Extract<ScopedStep, { kind: "invoke" }> }) {
  const d = step.detail;
  return <><Fact name="command" label="Command"><code>{d.command}</code></Fact><Fact name="input" label="Passes in"><Fields fields={d.input} onNavigate={onNavigate} /></Fact><Fact name="answers" label="Answers"><Literal value={d.answers} /></Fact><Writes bind={d.bind} values={values} onNavigate={onNavigate} /></>;
}
function Decide({ step, onNavigate }: Props & { step: Extract<ScopedStep, { kind: "decide" }> }) {
  return <Fact name="condition" label="Condition"><FormulaView formula={step.detail.condition} onNavigate={onNavigate} /></Fact>;
}
function Wait({ step, values, onNavigate }: Props & { step: Extract<ScopedStep, { kind: "wait" }> }) {
  const d = step.detail;
  return <><Fact name="event" label="Event"><Literal value={d.event} /></Fact><Fact name="correlation" label="Correlation">{d.correlation ? <FormulaView formula={d.correlation} onNavigate={onNavigate} /> : <p>None</p>}</Fact><Fact name="deadline_ms" label="Deadline (milliseconds)"><Literal value={d.deadline_ms} /></Fact><Writes bind={d.bind} values={values} onNavigate={onNavigate} /></>;
}
function Call({ step, values, onNavigate }: Props & { step: Extract<ScopedStep, { kind: "call" }> }) {
  const d = step.detail;
  return <><Fact name="playbook_id" label="Playbook ID"><code>{d.playbook_id}</code></Fact><Fact name="playbook_name" label="Playbook"><p>{d.playbook_name}</p></Fact><Fact name="entry" label="Entry"><p>{d.entry}</p></Fact><Fact name="mode" label="Mode"><p>{d.mode}</p></Fact>
    <Fact name="input" label="Passes in"><Fields fields={d.input} onNavigate={onNavigate} /></Fact>
    <Fact name="outcomes" label="Gets back"><ul>{d.outcomes.map((outcome, i) => <li key={i}><strong>{outcome.name}</strong><ShapeView value={outcome.returns} />{outcome.exit === null ? <p className={styles.warning}>Missing exit for outcome {outcome.name}</p> : <p>Exit: {outcome.exit}</p>}</li>)}</ul></Fact>
    <Writes bind={d.bind} values={values} onNavigate={onNavigate} /></>;
}
function Join({ step, values, chains, onNavigate }: Props & { step: Extract<ScopedStep, { kind: "join" }> }) {
  const d = step.detail;
  return <><Fact name="members" label="Members"><ul>{d.members.map((member, i) => <li key={i}><strong>{member.key ?? `Member ${i + 1}`}</strong> reads <code>{member.value}</code>{member.written_by && <>, written by <StepLink id={member.written_by} onNavigate={onNavigate} /></>}<p>Command: {member.command ?? "None"}; Playbook: {member.playbook_id ?? "None"}</p></li>)}</ul></Fact>
    <Fact name="mode" label="Mode"><p>{d.mode}</p></Fact><Fact name="accepted_outcomes" label="Accepted outcomes"><Literal value={d.accepted_outcomes} /></Fact><Fact name="deadline_ms" label="Deadline (milliseconds)"><Literal value={d.deadline_ms} /></Fact><Fact name="remaining" label="Unfinished members"><p>{d.remaining}</p></Fact>
    {chains.filter(chain => chain.steps.includes(step.id)).map((chain, i) => <p key={i}>Step {chain.steps.indexOf(step.id) + 1} of {chain.steps.length} branching on the answer to {chain.label} (member {chain.member}).</p>)}
    <Writes bind={d.bind} values={values} onNavigate={onNavigate} /></>;
}
function ForEach({ step, values, onNavigate }: Props & { step: Extract<ScopedStep, { kind: "for_each" }> }) {
  const d = step.detail;
  return <><Fact name="items" label="Items"><FormulaView formula={d.items} onNavigate={onNavigate} /></Fact><Fact name="body" label="Body"><ul>{d.body.map((id, i) => <li key={i}><StepLink id={id} onNavigate={onNavigate} /></li>)}</ul></Fact><Writes bind={d.bind} values={values} onNavigate={onNavigate} /></>;
}
function Return({ step, onNavigate }: Props & { step: Extract<ScopedStep, { kind: "return" }> }) {
  return <><Fact name="outcome" label="Outcome"><p>{step.detail.outcome}</p></Fact><Fact name="output" label="Output"><FormulaView formula={step.detail.output} onNavigate={onNavigate} /></Fact></>;
}
type Props = { step: ScopedStep; values: Value[]; chains: Chain[] } & Navigate;
export function StepDetailFields(props: Props) {
  const { step } = props;
  switch (step.kind) {
    case "invoke": return <Invoke {...props} step={step} />;
    case "decide": return <Decide {...props} step={step} />;
    case "wait": return <Wait {...props} step={step} />;
    case "call": return <Call {...props} step={step} />;
    case "join": return <Join {...props} step={step} />;
    case "for_each": return <ForEach {...props} step={step} />;
    case "return": return <Return {...props} step={step} />;
  }
}
export function ScopedStepInspector({ step, values, chains, onNavigate, onClose, headingRef, sourceLink, onFollowCall }: Props & { sourceLink?: string | undefined; onFollowCall?: (step: Extract<ScopedStep, { kind: "call" }>) => void; onClose: () => void; headingRef: RefObject<HTMLHeadingElement | null> }) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [step.id]);
  return <aside className={styles.stepDetail} aria-label="Step details"><header className={styles.stepHeader}><div><span className={styles.stepKind}>{step.kind}</span><h3 ref={headingRef} tabIndex={-1}>{step.title}</h3></div><ActionButton aria-label="Close step details" onClick={onClose}><X size={16} aria-hidden /></ActionButton></header>
    <div className={styles.stepBody} ref={body}>
      {step.kind === "call" && onFollowCall && <button type="button" onClick={() => onFollowCall(step)}>Open called playbook</button>}
      <StepDetailFields step={step} values={values} chains={chains} onNavigate={onNavigate} />
      <section className={styles.detailSection}><h4>Ways out</h4><ul>{step.exits.map((exit, i) => <li key={i}><strong>{exit.label}</strong>: {exit.when}; {exit.to === null ? "No target" : <StepLink id={exit.to} onNavigate={onNavigate} />}{exit.ends_run && "; Ends run"}</li>)}<li>Error: {step.error_exit ? <>When the step fails — <StepLink id={step.error_exit.to} onNavigate={onNavigate} /></> : "No error exit configured"}</li></ul></section>
      <section className={styles.detailSection}><h4>From the document</h4>{step.source ? <><p>{sourceLink ? <Link to={sourceLink}>Line {step.source.line}</Link> : <>Line {step.source.line}</>}</p><blockquote className={styles.formula}>{step.source.text}</blockquote></> : <p>No source recorded.</p>}</section>
      <section className={`${styles.detailSection} ${styles.markdown}`}><h4>How a {step.kind} works</h4><Markdown skipHtml disallowedElements={["img"]} components={{ h1: "h5", h2: "h5", h3: "h5", h4: "h5" }}>{step.reference.summary_markdown}</Markdown><a href={step.reference.url}>Full reference</a></section>
      <section className={styles.detailSection}><h4>Compiled step</h4><ShapeView value={step.raw} /></section>
    </div>
  </aside>;
}
