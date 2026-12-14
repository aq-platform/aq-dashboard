import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BINDING_DEFAULT_INTELLIGENCE, BINDING_DEFAULT_ROLE, type ProjectBindingView } from "../../api/adapters/projectBindings";
import { queryKey } from "../../api/queryKeys";
import { levelLabel } from "../../api/roleSettings";
import { useSession } from "../../app/session";
import { useDraft } from "../../app/useDraft";
import { ActionButton } from "../../components/layout/Workspace";
import { QueryStatus } from "../../components/QueryStatus/QueryStatus";
import { PROJECT_QUERIES, projectRefusal } from "./projectControlRequests";
import { APP, configuration, configureProject, isRegistration, projectOptions, registerProject,
  validName, validRepository, type Defaults, type Options, type Registration } from "./projectRegistration";
import styles from "./ProjectBindings.module.css";

type Edit = ReturnType<typeof configuration>;
type Change = Registration | Edit;

function choose(values: string[], preferred: string) {
  return values.includes(preferred) ? preferred : values[0] ?? "";
}

function OptionsList({ values, level }: { values: string[]; level?: boolean }) {
  return values.map(value => <option key={value} value={value}>{level ? levelLabel(value) : value === APP ? "GitHub App" : value}</option>);
}

function ProjectFields({ project, options, disabled, onSubmit }: {
  project?: ProjectBindingView; options: Options; disabled: boolean; onSubmit(values: Defaults, registration?: Registration): void;
}) {
  const [mode, setMode] = useState<Registration["mode"]>("existing");
  const [repository, setRepository] = useState("");
  const [name, setName] = useState(project?.name ?? "");
  const [profile, setProfile] = useState(choose(options.profiles, APP));
  const title = name.trim() || (!project ? repository.trim() : "");
  const valid = validName(title) && (!!project || validRepository(repository.trim()));
  const unavailable = project ? null : options.unavailable || (!options.owners.length ? "No GitHub owner is connected." :
    !options.profiles.length ? "Connect the GitHub App or configure a token profile first." :
    !options.environments.length ? "Configure a worker environment first." :
    mode === "create" && profile === APP && !options.app_creation ? "Repository creation is unavailable. Connect an existing repository instead." : null);
  const blocked = !!unavailable || !options.roles.length || !options.levels.length;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || disabled || !valid) return;
    const data = new FormData(event.currentTarget);
    const get = (key: string) => String(data.get(key) ?? "");
    const values = { name: title, default_role: get("role"), default_intelligence: get("level") };
    onSubmit(values, project ? undefined : {
      ...values, mode, operation_id: crypto.randomUUID(), environment: get("environment"),
      github: { owner: get("owner"), name: repository.trim() }, credential_profile: profile,
    });
  }
  return <form onSubmit={submit}>
    <fieldset disabled={disabled} className={styles.fields}>
      {!project && <>
        <label>Repository source
          <select value={mode} onChange={e => setMode(e.target.value === "create" ? "create" : "existing")}>
            <option value="existing">Existing GitHub repository</option>
            <option value="create">New private repository</option>
          </select>
        </label>
        <div className={styles.pair}>
          <label>GitHub owner<select name="owner" required><OptionsList values={options.owners} /></select></label>
          <label>Repository name<input required autoComplete="off" spellCheck={false} value={repository}
            onChange={e => setRepository(e.target.value)} placeholder="my-repository" /></label>
        </div>
        {repository && !validRepository(repository.trim()) && <p role="alert">Use just the repository name, without a URL or .git suffix.</p>}
        {mode === "create" && <p className={styles.meta}>AQ adds a README on main. {profile === APP ? "Choose an unused repository name." : "An existing empty private repository with this name will receive that first commit."}</p>}
      </>}
      <label>Project name<input required={!!project} value={name} autoComplete="off" placeholder={repository.trim() || "Display name in AQ"} onChange={e => setName(e.target.value)} /></label>
      {name && !validName(name) && <p role="alert">Choose a name of 1 to 128 bytes without control characters.</p>}
      <div className={styles.pair}>
        <label>Default role<select name="role" required defaultValue={choose(options.roles, project?.defaultRole ?? BINDING_DEFAULT_ROLE)}>
          <OptionsList values={options.roles} />
        </select></label>
        <label>Default level<select name="level" required defaultValue={choose(options.levels, project?.defaultIntelligence ?? BINDING_DEFAULT_INTELLIGENCE)}>
          <OptionsList values={options.levels} level />
        </select></label>
      </div>
      {!project && <>
        <label>Worker environment<select name="environment" required><OptionsList values={options.environments} /></select></label>
        {options.profiles.length > 1 && <label>GitHub connection<select value={profile} required onChange={e => setProfile(e.target.value)}><OptionsList values={options.profiles} /></select></label>}
        <p className={styles.meta}>Enrolled workers can start immediately. Delivery uses pull requests{options.profiles.length === 1 && (profile === APP ? " via the GitHub App" : ` via ${profile}`)}.</p>
      </>}
    </fieldset>
    {blocked && <p role="alert">{unavailable ?? "Activate a role and intelligence level in Settings first."}</p>}
    <ActionButton className={styles.start} type="submit" disabled={disabled || blocked || !valid}>
      {project ? "Save changes" : mode === "create" ? "Create repository and project" : "Connect repository"}
    </ActionButton>
  </form>;
}

export function ProjectEditor({ project }: { project?: ProjectBindingView }) {
  const { bootstrap, queryContext } = useSession();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const [registration, setRegistration] = useDraft<Registration | null>("project-registration", null, isRegistration);
  const [edit, setEdit] = useState<Edit | null>(null);
  const pending = project ? edit : registration;
  const allowed = bootstrap.capability("projects.register").enabled;
  const options = useQuery({
    queryKey: queryKey(queryContext, "project-registration-options", {}),
    queryFn: ({signal}) => projectOptions(signal), retry: false, enabled: allowed && open && !pending,
  });
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open && dialog.current?.open) { dialog.current.close(); opener.current?.focus(); }
  }, [open]);
  if (!allowed) return null;

  function remember(change: Change | null) {
    if (change && "github" in change) setRegistration(change);
    else if (project) setEdit(change);
    else setRegistration(null);
  }
  async function refresh() {
    await client.invalidateQueries({ predicate: q => q.queryKey.includes(queryContext.principalId)
      && q.queryKey.some(k => PROJECT_QUERIES.has(String(k))) });
  }
  async function send(change: Change) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setError(""); remember(change);
    try {
      const result = "github" in change ? await registerProject(change) : await configureProject(project!.id, change);
      if (result.kind === "saved") {
        remember(null);
        setOpen(false);
        setNotice("github" in change ? `${change.name} added.` : "Project settings saved.");
        await refresh();
      } else {
        if (result.kind === "refused") remember(null);
        setError(result.message);
      }
    } catch (e) {
      if (projectRefusal(e) && !e.effectUnknown) {
        remember(null);
        setError(e.serverMessage ?? "AQ refused the change. Check the settings and try again.");
        if (e.status === 409) await refresh();
      } else {
        setError("AQ did not confirm the change. Retry this same operation to check its outcome.");
      }
    } finally { setBusy(false); lock.current = false; }
  }

  return <>
    <ActionButton ref={opener} className={project ? undefined : styles.start} onClick={() => { setNotice(""); setOpen(true); }}>
      {project ? "Configure" : pending ? "Resume adding project" : "Add project"}
    </ActionButton>
    {notice && <span role="status" className={styles.meta}>{notice}</span>}
    <dialog className={styles.dialog} ref={dialog} aria-labelledby={heading} onCancel={e => { e.preventDefault(); if (!lock.current) setOpen(false); }}>
      <h2 id={heading}>{project ? `Configure ${project.name}` : "Add project"}</h2>
      {open && <>
        {error && <p role="alert">{error}</p>}
        {(!pending || busy) && options.data && <div hidden={!!pending}><ProjectFields project={project} options={options.data} disabled={busy} onSubmit={(values, registration) =>
          void send(registration ?? configuration(project!, values))} /></div>}
        {pending ? <>
          <p>{("github" in pending ? `${pending.github.owner}/${pending.github.name}` : pending.binding.name)}</p>
          {busy ? <p role="status">{project ? "Saving project…" : "Connecting GitHub, Graph and workers…"}</p> :
            <div className={styles.controls}>
              <ActionButton onClick={() => void send(pending)}>Retry same operation</ActionButton>
              <ActionButton onClick={() => { remember(null); setError(""); void refresh(); }}>Dismiss and refresh list</ActionButton>
            </div>}
        </> : !options.data &&
          <QueryStatus status={options.isError ? "error" : "pending"} label="project settings" error={options.error} onRetry={() => void options.refetch()} />}
        <ActionButton className={styles.cancel} disabled={busy} onClick={() => { setOpen(false); if (!pending) setError(""); }}>{pending ? "Close" : "Cancel"}</ActionButton>
      </>}
    </dialog>
  </>;
}
