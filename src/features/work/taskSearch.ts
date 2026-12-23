import { LABEL_PARAM, labelParam } from "../../api/adapters/labelProgress";

const prefix = "label:";

/** Keep shared URLs and the search field interchangeable, including old combined text + label links. */
export function taskSearch(params: URLSearchParams) {
  const q = (params.get("q") ?? "").slice(0, 256).trim();
  const exact = q.startsWith(prefix) && labelParam(q.slice(prefix.length));
  if (exact) return { q: "", label: exact };
  return { q, label: labelParam(params.get(LABEL_PARAM)) };
}

export function searchText(q: string, label: string | null) {
  return q || (label ? prefix + label : "");
}

export function updateWorkFilter(previous: URLSearchParams, key: string, value: string) {
  const next = new URLSearchParams(previous);
  if (key === "q") {
    next.delete("cursor");
    const exact = value.startsWith(prefix) && labelParam(value.slice(prefix.length));
    if (exact) {
      next.delete("q");
      next.set(LABEL_PARAM, exact);
      return next;
    }
    // A single exact search is replaced by the next search. A separate label
    // chip on a combined text + label link can be removed independently.
    if (!previous.get("q")) next.delete(LABEL_PARAM);
  }
  if (value) next.set(key, value); else next.delete(key);
  return next;
}
