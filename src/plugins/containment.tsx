import { Component, useEffect, useSyncExternalStore, type ReactNode } from "react";
import type { PluginRuntime } from "./runtime";

export function usePlugins(runtime: PluginRuntime) {
  return useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot);
}
/** D2 mounts this under the shell; a stable runtime deduplicates StrictMode/remounts. */
export function PluginLoader({ runtime }: { runtime: PluginRuntime }) {
  useEffect(() => { void runtime.start(); }, [runtime]);
  return null;
}
interface BoundaryProps { runtime: PluginRuntime; name: string; children: ReactNode }
class PluginBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override componentDidCatch(error: unknown) {
    this.props.runtime.fail(this.props.name, error, `Plugin ${this.props.name} could not display its content.`);
  }
  override render() { return this.state.failed ? null : this.props.children; }
}
function Invoke<C>({ render, context }: { render(context: C): ReactNode; context: C }) {
  return render(context);
}
/** Invoke render below the boundary, never while constructing its children. */
export function PluginRender<C>({ runtime, name, render, context }: {
  runtime: PluginRuntime; name: string; render(context: C): ReactNode; context: C;
}) {
  const snapshot = usePlugins(runtime);
  if (!snapshot.entries.some(entry => entry.plugin.name === name)) return null;
  return <PluginBoundary key={name} runtime={runtime} name={name}><Invoke render={render} context={context} /></PluginBoundary>;
}
