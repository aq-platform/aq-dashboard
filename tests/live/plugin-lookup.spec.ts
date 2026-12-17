import { expect, test } from "@playwright/test";
import { lookupBase, lookupFlow } from "../support/lookup-flow";

test.use({ storageState: process.env.AQ_PLUGIN_STORAGE_STATE });

// Deliberately no routes, init scripts, fetch replacements, MSW or fallback fixtures.
for (const width of [1440, 390]) {
  test(`paired disposable example lookup ${width}px`, async ({ page, baseURL }, info) => {
    const url = new URL(baseURL!);
    expect(["127.0.0.1", "localhost", "[::1]"], "Use a loopback disposable AQ listener, never production").toContain(url.hostname);
    expect(process.env.AQ_PLUGIN_DISPOSABLE, "Set AQ_PLUGIN_DISPOSABLE=1 after preparing S3's disposable installation").toBe("1");
    const project = process.env.AQ_PLUGIN_PROJECT_ID;
    expect(project, "AQ_PLUGIN_PROJECT_ID must name the bound disposable project").toMatch(/^[0-9a-f-]{36}$/i);
    expect(lookupBase(baseURL!), "Paired acceptance requires a non-root dashboard base").not.toBe("");
    const response = await page.request.get(`${url.origin}${lookupBase(baseURL!)}/api/plugins`);
    expect(response.status(), "Missing signed-in S3 fixture: expected example v1.0.0; no fixture fallback is allowed").toBe(200);
    const plugins = (await response.json()).plugins;
    expect(plugins, "Install S3 example v1.0.0 with host_api 1 and ext.example.lookup before running live acceptance").toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "example", version: "1.0.0", host_api: 1, commands: ["ext.example.lookup"] }),
    ]));
    await page.setViewportSize({ width, height: 900 });
    await lookupFlow(page, info, { baseURL: baseURL!, project: project!, statuses: [200] });
  });
}
