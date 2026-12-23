import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { WORK_STATE_FILTERS, WORK_STATE_HINT, WORK_STATE_LABEL, type WorkStateFilter } from "./labels";
import { useWorkStateCounts } from "./useWorkStateCounts";
import { OPEN_STATES } from "../../api/adapters/taskListReadiness";
import { searchText } from "./taskSearch";
import { validLabel } from "../../api/adapters/labelProgress";
import { LabelToolbar } from "./LabelProgress";
import styles from "./WorkWorkspace.module.css";

export function WorkFilters({ q, state, label = null, allProjects, onChange }: {
  q: string;
  state: WorkStateFilter;
  label?: string | null;
  allProjects?: boolean;
  onChange(key: "q" | "state" | "label", value: string): void;
}) {
  const counts = useWorkStateCounts(q, label);
  const applied = searchText(q, label);
  const [draft, setDraft] = useState(applied);
  useEffect(() => setDraft(applied), [applied]);
  return <>
    <form role="search" className={styles.search} onSubmit={event => {
      event.preventDefault();
      const term = draft.trim();
      if (term.startsWith("label:") && !validLabel(term.slice(6))) {
        const input = event.currentTarget.querySelector("input")!;
        input.setCustomValidity("Enter a label after label: using 1–128 bytes and no control characters.");
        input.reportValidity();
        return;
      }
      onChange("q", term);
    }}>
      <label className="visually-hidden" htmlFor="find-task">Search tasks</label>
      <Search size={18} aria-hidden className={styles.searchIcon}/>
      <input id="find-task" type="search" enterKeyHint="search" maxLength={256} value={draft}
        placeholder="Find tasks or label:JIRA-512"
        title={`Find tasks ${allProjects ? "across projects" : "in this project"} by text or label. Use label:JIRA-512 to match only that label.`}
        onChange={event => {
          const value = event.target.value;
          event.target.setCustomValidity("");
          setDraft(value);
          if (!value && applied) onChange("q", "");
        }}/>
    </form>
    <div role="group" aria-label="Task state" className={styles.chips}>
      {[WORK_STATE_FILTERS.slice(0, 1), WORK_STATE_FILTERS.slice(1, 6), WORK_STATE_FILTERS.slice(6)].map((group, index) =>
        <span key={index} className={styles.chipGroup}>
          {group.map(option => <button key={option} type="button" className={styles.chip}
            data-state={option} aria-pressed={state === option} title={WORK_STATE_HINT[option]}
            onClick={() => onChange("state", option === "open" ? "" : option)}>
            {WORK_STATE_LABEL[option]}{counts.data && (option === "open" || OPEN_STATES.includes(option as typeof OPEN_STATES[number]))
              ? ` ${counts.data[option as "open" | typeof OPEN_STATES[number]]}` : ""}
          </button>)}
        </span>)}
    </div>
    {counts.data?.complete === false && <span role="status" className={styles.meta}>Counts cover available projects.</span>}
    {q && label && <LabelToolbar label={label} onClear={() => onChange("label", "")}/>}
  </>;
}
