// Browser-only fixture; self-contained so Playwright can serialize it.
export function installPluginDiscovery({ base, names, hold }: { base: string; names: string[] | null; hold: boolean }) {
  let release!: () => void;
  const painted = new Promise<void>(resolve => { release = resolve; });
  Object.assign(window, { releasePluginDiscovery: release, pluginDiscoveryComplete: false });
  const wrap = (inner: typeof fetch): typeof fetch => async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.pathname !== `${base}/api/plugins`) return inner(input, init);
    if (hold) await painted;
    Object.assign(window, { pluginDiscoveryComplete: true });
    return new Response(names === null ? null : JSON.stringify({ plugins: names.map(name => ({
      name, version: "1", host_api: name === "future" ? 2 : 1, commands: [], entry: `${base}/plugin-assets/${name}/index.js`,
    })) }), { status: names === null ? 404 : 200, headers: { "Content-Type": "application/json" } });
  };
  // MSW installs its fetch interceptor after init scripts. Keep discovery in
  // front of it. Each wrapper captures its delegate so MSW can safely retain
  // the previous wrapper as its original fetch without a recursive cycle.
  let current = wrap(window.fetch.bind(window));
  Object.defineProperty(window, "fetch", {
    configurable: true,
    get: () => current,
    set: (value: typeof fetch) => { current = wrap(value); },
  });
}
