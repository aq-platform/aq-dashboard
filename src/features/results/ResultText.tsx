import { Fragment, type ReactNode } from "react";

/** Keep worker prose literal; only explicit, valid HTTP(S) URLs become links. */
export function ResultText({ text }: { text: string }) {
  const nodes: ReactNode[] = [];
  let end = 0;
  // Avoid finding an HTTP URL inside another scheme or a malformed URL token.
  const urls = /(?<![\p{L}\p{N}_/.:@+%\\-])https?:\/\/[^\s<>"'`]+/giu;
  for (const match of text.matchAll(urls)) {
    const url = trimPunctuation(match[0]);
    if (!safeUrl(url)) continue;
    nodes.push(<Fragment key={`text-${end}`}>{wrapPaths(text.slice(end, match.index))}</Fragment>);
    nodes.push(<a key={match.index} href={url} target="_blank" rel="noopener noreferrer">{wrapPaths(url)}</a>);
    end = match.index + url.length;
  }
  nodes.push(<Fragment key={`text-${end}`}>{wrapPaths(text.slice(end))}</Fragment>);
  return <>{nodes}</>;
}

function safeUrl(text: string) {
  if (!/^https?:\/\/[^/?#]/iu.test(text) || /[\u0000-\u001f\u007f\\]/u.test(text)) return false;
  try {
    const url = new URL(text);
    return (url.protocol === "http:" || url.protocol === "https:") && !!url.hostname;
  } catch {
    return false;
  }
}

/** Sentence punctuation and unmatched closing brackets belong to the surrounding prose. */
function trimPunctuation(text: string) {
  const brackets: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  while (text) {
    const last = text.at(-1)!;
    const opening = brackets[last];
    if (/[.,;:!?]/u.test(last) || (opening && text.split(last).length > text.split(opening).length)) {
      text = text.slice(0, -1);
    } else break;
  }
  return text;
}

/** Preserve the card's path wrapping without changing its text or link destination. */
function wrapPaths(text: string) {
  return text.split(/(?<=[/\\])/).map((part, index, parts) => (
    <Fragment key={index}>{part}{index < parts.length - 1 && <wbr />}</Fragment>
  ));
}
