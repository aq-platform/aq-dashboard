import { useState } from "react";
import { ActionButton } from "../../components/layout/Workspace";
import { PlaybookDescription } from "./PlaybookDescription";
import { CompileSummary } from "./ScopedCompile";
import { ScopedWorkflow } from "./ScopedWorkflow";
import { ScopedReadState, useScopedRead } from "./scopedData";
import type { ScopedCompileRecord, ScopedGraph } from "./scopedContracts";
import styles from "./ScopedLibrary.module.css";

function SavedVersion({ compile, playbookPath, pending, onRestore }: {
  compile: ScopedCompileRecord;
  playbookPath: string;
  pending: boolean;
  onRestore(compileId: string): void;
}) {
  const description = useScopedRead<{ markdown: string }>(`${playbookPath}/compiles/${encodeURIComponent(compile.id)}/description`);
  const graph = useScopedRead<ScopedGraph>(`${playbookPath}/graph?${new URLSearchParams({ compile: compile.id })}`);
  return <div className={styles.savedVersion}>
    {!compile.active && <ActionButton disabled={pending} onClick={() => {
      if (window.confirm("Restore this version as the active playbook?")) onRestore(compile.id);
    }}>Restore this version</ActionButton>}
    {description.data && !description.isError ? <PlaybookDescription markdown={description.data.markdown} /> : <ScopedReadState query={description} label="version description" />}
    {graph.data && !graph.isError ? <ScopedWorkflow graph={graph.data} historical /> : <ScopedReadState query={graph} label="version workflow" />}
  </div>;
}

export function ScopedVersions({ compiles, playbookPath, pending, onRestore }: {
  compiles: ScopedCompileRecord[];
  playbookPath: string;
  pending: boolean;
  onRestore(compileId: string): void;
}) {
  const [open, setOpen] = useState<string>();
  if (!compiles.length) return <p>No compile attempts yet.</p>;
  return <ol className={styles.versions} aria-label="Compile history">
    {compiles.map(compile => {
      const when = new Date(compile.created_at_ms);
      const expanded = open === compile.id;
      return <li key={compile.id}>
        <time dateTime={when.toISOString()}>{when.toLocaleString()}</time>
        <CompileSummary compile={compile} />
        {compile.active && <p>Active version</p>}
        {compile.status === "saved" && <ActionButton aria-expanded={expanded}
          aria-label={`${expanded ? "Hide" : "View"} version from ${when.toLocaleString()}`}
          onClick={() => setOpen(expanded ? undefined : compile.id)}>{expanded ? "Hide version" : "View version"}</ActionButton>}
        {expanded && compile.status === "saved" && <SavedVersion compile={compile} playbookPath={playbookPath} pending={pending} onRestore={onRestore} />}
      </li>;
    })}
  </ol>;
}
