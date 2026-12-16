import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, useHref, useLocation, useNavigate, useParams } from "react-router";
import { Puzzle } from "lucide-react";
import { useScope } from "../app/scope";
import { useProjects } from "../app/useProjects";
import { NotFoundPage } from "../app/DestinationPage";
import { PageHeader } from "../components/layout/PageHeader";
import { ActionButton } from "../components/layout/Workspace";
import { Icon } from "../components/icons";
import { PluginLoader, PluginRender, usePlugins } from "./containment";
import { PluginRuntime, type WorkActionSpec } from "./runtime";
import type { WorkActionContext } from "./hostApi";
import shellStyles from "../app/Shell.module.css";
import dialogStyles from "../features/actions/RecordActions.module.css";

const PluginsContext = createContext<{ runtime: PluginRuntime; project: WorkActionContext["project"]; ready: boolean } | null>(null);

/** Lives for the signed-in shell lifetime, including navigation between destinations. */
export function PluginShell({ children, runtime: injected }: { children: ReactNode; runtime?: PluginRuntime }) {
  const [scope] = useScope();
  const projects = useProjects();
  const selected = scope.kind === "project" ? projects.data?.view.find(p => p.id === scope.project_id) : undefined;
  const project = scope.kind === "project" ? { id: scope.project_id, name: selected?.label ?? scope.project_id } : null;
  const navigate = useNavigate();
  const base = useHref("/").replace(/\/$/, "");
  const current = useRef({ project, navigate });
  current.current = { project, navigate };
  const [runtime] = useState(() => injected ?? new PluginRuntime({
    base, project: () => current.current.project,
    // React Router owns the basename; HostV1 paths already include it.
    navigate: path => { void current.current.navigate(path.slice(base.length) || "/"); },
  }));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let mounted = true;
    void runtime.start().then(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, [runtime]);
  return <PluginsContext value={{ runtime, project, ready }}><PluginLoader runtime={runtime} />{children}</PluginsContext>;
}

export function PluginNotices({ name }: { name?: string }) {
  const plugins = useContext(PluginsContext);
  return plugins ? <Notices runtime={plugins.runtime} name={name} /> : null;
}
function Notices({ runtime, name }: { runtime: PluginRuntime; name?: string }) {
  const { notices } = usePlugins(runtime);
  return <>{notices.filter(n => !name || n.name === name).map(n =>
    <div key={n.name} className={shellStyles.notice} role="alert">
      <p>{n.message}</p><ActionButton onClick={() => runtime.dismissNotice(n.name)} aria-label={`Dismiss plugin ${n.name} notice`}>Dismiss</ActionButton>
    </div>)}</>;
}
/** Keep plugin destinations in the existing desktop list and phone More sheet. */
export function PluginNavLinks({ search }: { search: string }) {
  const plugins = useContext(PluginsContext);
  return plugins ? <NavLinks runtime={plugins.runtime} search={search} /> : null;
}
function NavLinks({ runtime, search }: { runtime: PluginRuntime; search: string }) {
  const { entries } = usePlugins(runtime);
  return <>{entries.flatMap(({ plugin, pages }) => pages.filter(p => p.nav).map(p =>
    <li key={JSON.stringify([plugin.name, p.path])}><NavLink className={shellStyles.navLink}
      to={{ pathname: `/plugins/${encodeURIComponent(plugin.name)}/${p.path.replace(/^\/+|\/+$/g, "")}`, search }}>
      <Icon icon={Puzzle} /><span>{p.title}</span>
    </NavLink></li>))}</>;
}

export function PluginWorkActions() {
  const plugins = useContext(PluginsContext);
  return plugins ? <WorkActions runtime={plugins.runtime} project={plugins.project} /> : null;
}
function WorkActions({ runtime, project }: { runtime: PluginRuntime; project: WorkActionContext["project"] }) {
  const { entries } = usePlugins(runtime);
  if (!entries.some(entry => entry.workActions.length)) return null;
  return <div data-plugin-actions="">{entries.flatMap(({ plugin, workActions }) => workActions.map(spec =>
    <WorkAction key={JSON.stringify([plugin.name, spec.id])} runtime={runtime} name={plugin.name} spec={spec} project={project} />))}</div>;
}
function WorkAction({ runtime, name, spec, project }: {
  runtime: PluginRuntime; name: string; spec: WorkActionSpec; project: WorkActionContext["project"];
}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return <>
    <ActionButton ref={opener} onClick={() => setOpen(true)}>{spec.label}</ActionButton>
    {open && <PluginDialog title={spec.label} close={() => setOpen(false)} restore={() => opener.current?.focus()}>
      <PluginRender runtime={runtime} name={name} render={spec.render} context={{ project, close: () => setOpen(false) }} />
    </PluginDialog>}
  </>;
}
function PluginDialog({ title, close, restore, children }: { title: string; close(): void; restore(): void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const latest = useRef(restore);
  latest.current = restore;
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => { element.close(); latest.current(); };
  }, []);
  return <dialog ref={dialog} className={dialogStyles.dialog} aria-label={title}
    onKeyDown={event => {
      // Native modal tabbing can leave the page for the browser chrome.
      // The plugin may change its controls while the dialog is open.
      if (event.key !== "Tab" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
        "a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable=true]",
      )).filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert]") &&
        el.getClientRects().length && getComputedStyle(el).visibility === "visible");
      const first = controls[0], last = controls.at(-1);
      if (first && last && event.target === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }}
    onCancel={e => { e.preventDefault(); close(); }}
    onClose={e => { if (!e.currentTarget.open) close(); }}>
    <header className={dialogStyles.header}><h2>{title}</h2><ActionButton onClick={close} aria-label="Close plugin action">Close</ActionButton></header>
    {children}
  </dialog>;
}

export function PluginPage() {
  const plugins = useContext(PluginsContext);
  const { name = "", "*": path = "" } = useParams();
  return plugins ? <Page runtime={plugins.runtime} project={plugins.project} ready={plugins.ready} name={name} path={path} /> : <NotFoundPage />;
}
function Page({ runtime, project, ready, name, path }: {
  runtime: PluginRuntime; project: WorkActionContext["project"]; ready: boolean; name: string; path: string;
}) {
  const { entries, notices } = usePlugins(runtime);
  const entry = entries.find(e => e.plugin.name === name);
  // Longest segment prefix wins: a plugin may own both home/* and home/settings/*.
  const page = entry?.pages.map(spec => ({ spec, prefix: spec.path.replace(/^\/+|\/+$/g, "") }))
    .filter(({ prefix }) => !prefix || path === prefix || path.startsWith(`${prefix}/`))
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];
  if (notices.some(n => n.name === name)) return <PluginNotices name={name} />;
  if (!ready) return <p role="status">Loading plugin…</p>;
  if (!page) return <NotFoundPage />;
  const subpath = path.slice(page.prefix.length).replace(/^\//, "");
  return <><PageHeader title={page.spec.title} /><PluginRender key={JSON.stringify([name, page.prefix])}
    runtime={runtime} name={name} render={page.spec.render} context={{ project, subpath }} /></>;
}

/** Discovery failures and upgrades appear on Work; page failures stay on that plugin page. */
export function PluginWorkNotices() {
  const { pathname } = useLocation();
  return /^\/work(?:\/|$)/.test(pathname) ? <PluginNotices /> : null;
}
