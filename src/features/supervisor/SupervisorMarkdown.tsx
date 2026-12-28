import { memo, useMemo, type ComponentProps } from "react";
import Markdown, { type Components } from "react-markdown";
import { Link } from "react-router";
import remarkGfm from "remark-gfm";
import type { TaskReference } from "../../api/adapters/supervisor";
import { scopeSearch } from "../../app/scope";
import styles from "./SupervisorConversation.module.css";

const external = /^https?:\/\//i;
/** Supervisors cite an owner decision by its API address, on whatever host they reach AQ by; the owner reads it on the Decisions page. */
const ownerDecision = /^(?:https?:\/\/[^/]+)?\/api\/human\/owner-decisions\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
const SKIP_CONTAINERS = new Set(["link", "linkReference", "definition", "code", "inlineCode", "html", "yaml", "toml"]);

type MdastNode = {
  type: string;
  value?: string;
  url?: string;
  position?: { start?: { offset?: number }; end?: { offset?: number } };
  children?: MdastNode[];
  data?: { hProperties?: Record<string, string> };
};

type LineSpan = { start: number; text: string };

function splitLines(text: string, crlf: boolean): LineSpan[] {
  const lines: LineSpan[] = [];
  const re = crlf ? /\r?\n/g : /\n/g;
  let start = 0;
  for (const match of text.matchAll(re)) {
    lines.push({ start, text: text.slice(start, match.index) });
    start = match.index + match[0].length;
  }
  lines.push({ start, text: text.slice(start) });
  return lines;
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let pos = 0;
  while ((pos = haystack.indexOf(needle, pos)) !== -1) {
    count++;
    pos += needle.length;
  }
  return count;
}

function mapSpanToNodeValue(
  source: string,
  startOffset: number,
  endOffset: number,
  nodeValue: string,
  refStart: number,
  refEnd: number,
  minOffset: number,
): [number, number] | null {
  const token = source.slice(refStart, refEnd);
  if (endOffset - startOffset === nodeValue.length) {
    const localStart = refStart - startOffset;
    const localEnd = refEnd - startOffset;
    if (localStart >= minOffset && nodeValue.slice(localStart, localEnd) === token) {
      return [localStart, localEnd];
    }
    return null;
  }

  const raw = source.slice(startOffset, endOffset);
  const relStart = refStart - startOffset;
  const rawLines = splitLines(raw, true);
  const valLines = splitLines(nodeValue, false);
  if (rawLines.length === valLines.length) {
    let lineIdx = 0;
    while (lineIdx + 1 < rawLines.length && rawLines[lineIdx + 1]!.start <= relStart) lineIdx++;
    const rawLine = rawLines[lineIdx]!;
    const valLine = valLines[lineIdx]!;
    if (rawLine.text.endsWith(valLine.text)) {
      const prefixLen = rawLine.text.length - valLine.text.length;
      const localStart = valLine.start + (relStart - rawLine.start) - prefixLen;
      const localEnd = localStart + token.length;
      if (localStart >= minOffset && nodeValue.slice(localStart, localEnd) === token) {
        return [localStart, localEnd];
      }
    }
  }

  if (countOccurrences(raw, token) === countOccurrences(nodeValue, token)) {
    let nth = countOccurrences(raw.slice(0, relStart), token);
    let pos = 0;
    while ((pos = nodeValue.indexOf(token, pos)) !== -1) {
      if (nth === 0) {
        return pos >= minOffset ? [pos, pos + token.length] : null;
      }
      nth--;
      pos += token.length;
    }
  }
  return null;
}

/** Splits mdast text nodes at validated server `task_references` UTF-16 offsets without
 * re-parsing task titles or body slices as HTML or Markdown. */
function remarkTaskReferences(references: readonly TaskReference[], source: string) {
  return () => (tree: MdastNode) => {
    const visit = (parent: MdastNode) => {
      if (!parent.children || SKIP_CONTAINERS.has(parent.type)) return;
      for (let i = 0; i < parent.children.length; i++) {
        const node = parent.children[i]!;
        if (node.type !== "text") {
          visit(node);
          continue;
        }
        const value = node.value;
        const startOffset = node.position?.start?.offset;
        const endOffset = node.position?.end?.offset;
        if (typeof value !== "string" || typeof startOffset !== "number" || typeof endOffset !== "number") continue;

        const contained = references.filter(ref => startOffset <= ref.start && ref.end <= endOffset);
        if (!contained.length) continue;

        const replacement: MdastNode[] = [];
        let cursor = 0;
        for (const ref of contained) {
          const span = mapSpanToNodeValue(source, startOffset, endOffset, value, ref.start, ref.end, cursor);
          if (!span) continue;
          const [localStart, localEnd] = span;
          if (localStart > cursor) replacement.push({ type: "text", value: value.slice(cursor, localStart) });
          const caption = ref.title.trim() ? ref.title : source.slice(ref.start, ref.end);
          const to = `/work/${encodeURIComponent(ref.task_id)}${scopeSearch({ kind: "project", project_id: ref.project_id })}`;
          replacement.push({
            type: "link",
            url: to,
            data: { hProperties: { "data-task-ref": "true" } },
            children: [{ type: "text", value: caption }],
          });
          cursor = localEnd;
        }
        if (!replacement.length) continue;
        if (cursor < value.length) replacement.push({ type: "text", value: value.slice(cursor) });
        parent.children.splice(i, 1, ...replacement);
        i += replacement.length - 1;
      }
    };
    visit(tree);
  };
}

// Raw HTML is dropped (skipHtml) and react-markdown's default urlTransform strips
// javascript:/data:/vbscript: targets; images are never fetched from message text.
const components: Components = {
  h1: "h3", h2: "h4", h3: "h5", h4: "h6", h5: "h6",
  pre: ({ node: _node, ...rest }: ComponentProps<"pre"> & { node?: unknown }) =>
    <pre {...rest} tabIndex={0} />,
  a: ({ node: _node, href = "", children, ...rest }: ComponentProps<"a"> & { node?: unknown; "data-task-ref"?: string }) => {
    if (rest["data-task-ref"] === "true") {
      const { "data-task-ref": _marker, ...linkProps } = rest;
      return <Link {...linkProps} to={href}>{children}</Link>;
    }
    const decision = ownerDecision.exec(href);
    if (decision) return <Link {...rest} to={`/decisions/${decision[1]}?kind=question`}>{children}</Link>;
    return external.test(href)
      ? <a {...rest} href={href} target="_blank" rel="noopener noreferrer">{children}</a>
      : <a {...rest} href={href}>{children}</a>;
  },
  // Wide tables scroll inside their own focusable region instead of widening the chat.
  table: ({ node: _node, ...rest }: ComponentProps<"table"> & { node?: unknown }) =>
    <div className={styles.tableScroll} role="region" aria-label="Table" tabIndex={0}><table {...rest} /></div>,
};

type RemarkPlugins = NonNullable<ComponentProps<typeof Markdown>["remarkPlugins"]>;
const defaultPlugins: RemarkPlugins = [remarkGfm];

function sameTaskReferences(a?: readonly TaskReference[], b?: readonly TaskReference[]) {
  if (a === b) return true;
  if (!a?.length && !b?.length) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((ref, i) => {
    const other = b[i]!;
    return ref.start === other.start && ref.end === other.end
      && ref.project_id === other.project_id && ref.task_id === other.task_id && ref.title === other.title;
  });
}

/** Safe client-side Markdown for supervisor and owner messages. The stored message text is never
 * altered; partial Markdown (an open fence, half a table) renders as whatever it parses to so far. */
export const SupervisorMarkdown = memo(function SupervisorMarkdown({
  source,
  taskReferences,
}: {
  source: string;
  taskReferences?: readonly TaskReference[];
}) {
  const plugins = useMemo<RemarkPlugins>(
    () => (taskReferences?.length ? [remarkGfm, remarkTaskReferences(taskReferences, source)] : defaultPlugins),
    [taskReferences, source],
  );
  return <div className={`${styles.body} ${styles.markdown}`}>
    <Markdown remarkPlugins={plugins} skipHtml disallowedElements={["img"]} components={components}>{source}</Markdown>
  </div>;
}, (prev, next) => prev.source === next.source && sameTaskReferences(prev.taskReferences, next.taskReferences));
