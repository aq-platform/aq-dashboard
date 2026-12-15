import { Link } from "react-router";
import { ActionButton, Toolbar } from "../../components/layout/Workspace";
import type { CompileAnswer, CompileDifference, ScopedCompileRecord } from "./scopedContracts";
import styles from "./ScopedLibrary.module.css";

const outcomes: Record<ScopedCompileRecord["status"], string> = {
  running: "Compiling",
  saved: "Saved",
  needs_answer: "Needs an answer",
  refused: "Compile refused",
  unable: "Could not compile",
  failed: "Compile failed",
};

const differenceLabels: Record<CompileDifference["what"], string> = {
  call_input: "Call input changed",
  outcome: "Outcome changed",
  missing_call: "A call was missing",
  extra_call: "An extra call was made",
};

export function CompileSummary({ compile }: { compile: ScopedCompileRecord }) {
  return <>
    <p><strong>{outcomes[compile.status]}</strong> · {compile.by.name} ({compile.by.kind})</p>
    {compile.edited_by && <p>Edited by {compile.edited_by.name} ({compile.edited_by.kind})</p>}
    {compile.message && <p>{compile.message}</p>}
  </>;
}

function DifferenceCard({ difference, playbookName, to }: { difference: CompileDifference; playbookName: string; to: string }) {
  return <article className={styles.difference}>
    <h4>{difference.case}</h4>
    <p>{difference.situation}</p>
    <p><Link to={to}>{playbookName} · {difference.step_id}</Link></p>
    <p>{differenceLabels[difference.what]}{difference.field !== null && <> · <code>{difference.field}</code></>}</p>
    <dl className={styles.comparison}>
      <div><dt>Expected</dt><dd><pre>{JSON.stringify(difference.expected, null, 2)}</pre></dd></div>
      <div><dt>Actual</dt><dd><pre>{JSON.stringify(difference.actual, null, 2)}</pre></dd></div>
    </dl>
  </article>;
}

export function ScopedCompile({ compile, pending, refreshing, onCompile, onRefresh, onAnswer, stepLink, playbookName }: {
  compile?: ScopedCompileRecord;
  pending: boolean;
  refreshing: boolean;
  onCompile(): void;
  onRefresh(): void;
  onAnswer(compileId: string, answer: CompileAnswer): void;
  stepLink(playbookId: string, stepId: string): string;
  playbookName(playbookId: string): string;
}) {
  return <div className={styles.compilePanel}>
    <div aria-live="polite">
      {compile ? <>
        <CompileSummary compile={compile} />
        <p>{compile.abilities_changed ? "Abilities changed" : "Abilities unchanged"}</p>
      </> : <p>No compile attempts yet.</p>}
    </div>
    {compile?.status === "needs_answer" && <section aria-label="Compile differences">
      <h3>Differences</h3>
      {compile.differences.map((difference, index) => <DifferenceCard key={index} difference={difference}
        playbookName={playbookName(difference.playbook_id)} to={stepLink(difference.playbook_id, difference.step_id)} />)}
    </section>}
    <Toolbar>
      {compile?.status === "needs_answer" && <>
        <ActionButton disabled={pending} onClick={() => onAnswer(compile.id, "keep")}>Keep the old behaviour</ActionButton>
        <ActionButton disabled={pending} onClick={() => onAnswer(compile.id, "intended")}>This change is intended</ActionButton>
      </>}
      <ActionButton disabled={pending || compile?.status === "running"} onClick={onCompile}>Compile again</ActionButton>
      {compile?.status === "running" && <ActionButton disabled={pending || refreshing} onClick={onRefresh}>Refresh compile status</ActionButton>}
    </Toolbar>
  </div>;
}
