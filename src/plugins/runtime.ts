import type { HostV1 } from "./hostApi";
import { createHost, type HostDependencies } from "./host";

export interface PluginDescriptor { name: string; version: string; host_api: number; entry: string; commands: string[] }
export type WorkActionSpec = Parameters<HostV1["slots"]["workAction"]>[0];
export type PageSpec = Parameters<HostV1["slots"]["page"]>[0];
export interface PluginRegistration {
  plugin: PluginDescriptor;
  workActions: readonly WorkActionSpec[];
  pages: readonly PageSpec[];
}
export interface PluginNotice { name: string; message: string }
export interface PluginSnapshot { entries: readonly PluginRegistration[]; notices: readonly PluginNotice[] }
export interface RuntimeDependencies extends HostDependencies {
  origin?: string;
  importModule?: (url: string) => Promise<{ register(host: HostV1): void | Promise<void> }>;
  afterPaint?: () => Promise<void>;
  log?: (name: string, error: unknown) => void;
}
/** Two frames ensure a paint opportunity before discovery/import. Called only by start(). */
export function afterFirstPaint(): Promise<void> {
  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}
/** Own one instance per signed-in shell lifetime; remounts can safely call start again. */
export class PluginRuntime {
  private snapshot: PluginSnapshot = { entries: [], notices: [] };
  private listeners = new Set<() => void>();
  private failed = new Set<string>();
  private started?: Promise<void>;
  constructor(private readonly deps: RuntimeDependencies) {}
  getSnapshot = (): PluginSnapshot => this.snapshot;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(snapshot: PluginSnapshot) {
    this.snapshot = snapshot;
    this.listeners.forEach(listener => listener());
  }
  fail = (name: string, error: unknown, message = `Plugin ${name} could not be loaded.`): void => {
    if (this.failed.has(name)) return;
    this.failed.add(name);
    (this.deps.log ?? ((plugin, cause) => console.error(`Plugin ${plugin}`, cause)))(name, error);
    this.publish({
      entries: this.snapshot.entries.filter(entry => entry.plugin.name !== name),
      notices: [...this.snapshot.notices, { name, message }],
    });
  };
  dismissNotice = (name: string): void => {
    this.publish({ ...this.snapshot, notices: this.snapshot.notices.filter(notice => notice.name !== name) });
  };
  start = (): Promise<void> => this.started ??= this.load();
  private async load() {
    await (this.deps.afterPaint ?? afterFirstPaint)();
    const host = createHost({ name: "", version: "" }, { workAction() {}, page() {} }, this.deps);
    const result = await host.request<{ plugins: PluginDescriptor[] }>("GET", "/api/plugins");
    if (!result.ok && result.status === 404) return;
    if (!result.ok || !result.body || !Array.isArray(result.body.plugins)) {
      this.fail("discovery", result.body, "Dashboard plugins could not be listed.");
      return;
    }
    const seen = new Set<string>();
    await Promise.all(result.body.plugins.map(async plugin => {
      if (seen.has(plugin.name)) return;
      seen.add(plugin.name);
      if (plugin.host_api !== 1) {
        this.fail(plugin.name, new Error(`Unsupported host API ${plugin.host_api}`), `Plugin ${plugin.name} needs a newer AQ.`);
        return;
      }
      try {
        const origin = this.deps.origin ?? location.origin;
        const url = new URL(plugin.entry, origin);
        if (url.origin !== origin) throw new Error("Plugin modules must be same-origin");
        const module = await (this.deps.importModule ?? (url => import(/* @vite-ignore */ url)))(url.href);
        const workActions: WorkActionSpec[] = [];
        const pages: PageSpec[] = [];
        let registering = true;
        const slots: HostV1["slots"] = {
          workAction(spec) {
            if (!registering) throw new Error("Register slots during register(host)");
            if (workActions.some(item => item.id === spec.id)) throw new Error(`Duplicate action ${spec.id}`);
            workActions.push(spec);
          },
          page(spec) {
            if (!registering) throw new Error("Register slots during register(host)");
            if (pages.some(item => item.path === spec.path)) throw new Error(`Duplicate page ${spec.path}`);
            pages.push(spec);
          },
        };
        // Publish atomically: partial registrations from a throwing register never escape.
        try { await module.register(createHost(plugin, slots, this.deps)); }
        finally { registering = false; }
        this.publish({ ...this.snapshot, entries: [...this.snapshot.entries, { plugin, workActions, pages }] });
      } catch (error) { this.fail(plugin.name, error); }
    }));
  }
}
