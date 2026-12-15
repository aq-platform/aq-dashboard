import { useEffect, useRef, type ReactNode } from "react";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import { Panel } from "../../components/layout/Workspace";
import type { ScopedStep } from "./scopedContracts";
import styles from "./WorkflowGraph.module.css";

function sourceBlocks(line: number): Components {
  const block = (Tag: "p" | "li" | "pre" | "h3" | "h4" | "h5" | "h6") =>
    ({ node, children }: ExtraProps & { children?: ReactNode }) => {
      const pos = node?.position;
      const hit = pos && pos.start.line <= line && line <= pos.end.line;
      return <Tag {...(hit ? { tabIndex: -1, "data-source-line": line } : {})}>{children}</Tag>;
    };
  return { p: block("p"), li: block("li"), pre: block("pre"), h1: block("h3"), h2: block("h4"), h3: block("h5"), h4: block("h6"), h5: block("h6"), h6: block("h6") };
}

export function PlaybookDescription({ markdown, source }: { markdown: string; source?: ScopedStep["source"] }) {
  const body = useRef<HTMLDivElement>(null);
  const current = source && markdown.split(/\r?\n/)[source.line - 1] === source.text;
  useEffect(() => {
    if (!source) return;
    const location = body.current?.querySelector<HTMLElement>("[data-source-line]");
    location?.focus();
    location?.scrollIntoView?.({ block: "center" });
  }, [markdown, source]);
  return <Panel title="Description">
    <div className={styles.markdown} ref={body}>
      {source && !current && <p role="status">The description has changed since this step was compiled.</p>}
      <Markdown skipHtml disallowedElements={["img"]} components={current ? sourceBlocks(source.line) : {
        h1: "h3", h2: "h4", h3: "h5", h4: "h6", h5: "h6",
      }}>{markdown}</Markdown>
    </div>
  </Panel>;
}
