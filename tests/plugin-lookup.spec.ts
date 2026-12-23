import { randomUUID } from "node:crypto";
import { test } from "@playwright/test";
import { lookupFlow } from "./support/lookup-flow";
import { lookupProject, type LookupMode } from "./support/lookup-protocol";

for (const width of [1440, 390]) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });
    for (const [mode, statuses] of [
      ["owner", [200]], ["unknown", [503, 200]], ["unknown-always", [503, 503]], ["viewer", [403]],
    ] as [LookupMode, number[]][]) {
      test(`${mode}: example lookup through local HTTP fixture`, async ({ page, baseURL }, info) => {
        await page.context().addCookies([
          { name: "lookup-mode", value: mode, url: baseURL! },
          { name: "lookup-session", value: randomUUID(), url: baseURL! },
        ]);
        await lookupFlow(page, info, { baseURL: baseURL!, project: lookupProject, statuses, refused: mode === "viewer", neighbors: true });
      });
    }
  });
}
