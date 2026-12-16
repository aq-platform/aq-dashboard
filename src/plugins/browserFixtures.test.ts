import { afterEach, expect, test, vi } from "vitest";
import { installPluginDiscovery } from "../../tests/support/plugin-discovery";

const originalFetch = Object.getOwnPropertyDescriptor(window, "fetch")!;
afterEach(() => {
  Object.defineProperty(window, "fetch", originalFetch);
  Reflect.deleteProperty(window, "releasePluginDiscovery");
  Reflect.deleteProperty(window, "pluginDiscoveryComplete");
});

test.each(["", "/aq"])("discovery under '%s' survives an interceptor retaining the previous fetch", async base => {
  const network = vi.fn<typeof fetch>(async () => new Response("network"));
  Object.defineProperty(window, "fetch", { configurable: true, writable: true, value: network });
  installPluginDiscovery({ base, names: ["healthy", "future"], hold: true });
  // A fetch interceptor retains the original fetch for unhandled requests.
  // Guard the call count so a recursive fixture fails without overflowing.
  const previous = window.fetch;
  const interceptor = vi.fn<typeof fetch>(async (input, init) => {
    if (interceptor.mock.calls.length > 2) throw new Error("Recursive fetch fixture");
    return previous(input, init);
  });
  window.fetch = interceptor;
  const init: RequestInit = { method: "GET", credentials: "same-origin" };
  expect(await (await window.fetch(`${base}/api/v1/bootstrap`, init)).text()).toBe("network");
  expect(interceptor).toHaveBeenCalledExactlyOnceWith(`${base}/api/v1/bootstrap`, init);
  expect(network).toHaveBeenCalledExactlyOnceWith(`${base}/api/v1/bootstrap`, init);

  const state = window as unknown as { releasePluginDiscovery(): void; pluginDiscoveryComplete: boolean };
  const discovery = window.fetch(`${base}/api/plugins`);
  expect(state.pluginDiscoveryComplete).toBe(false);
  state.releasePluginDiscovery();
  expect(await (await discovery).json()).toEqual({ plugins: [
    { name: "healthy", version: "1", host_api: 1, commands: [], entry: `${base}/plugin-assets/healthy/index.js` },
    { name: "future", version: "1", host_api: 2, commands: [], entry: `${base}/plugin-assets/future/index.js` },
  ] });
  expect(state.pluginDiscoveryComplete).toBe(true);
  expect(interceptor).toHaveBeenCalledTimes(1);
  expect(network).toHaveBeenCalledTimes(1);
});

test("old-server discovery remains a local 404 after fetch replacement", async () => {
  const network = vi.fn<typeof fetch>();
  Object.defineProperty(window, "fetch", { configurable: true, writable: true, value: network });
  installPluginDiscovery({ base: "", names: null, hold: false });
  const previous = window.fetch;
  window.fetch = (input, init) => previous(input, init);
  expect((await window.fetch("/api/plugins")).status).toBe(404);
  expect(network).not.toHaveBeenCalled();
});
