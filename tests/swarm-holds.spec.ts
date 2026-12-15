import { expect, test, type Page } from "@playwright/test";

const disk = "Low disk space · 26.1 GiB free · 32 GiB required";
const remedy = "Free space on the sandbox disk. AQ resumes automatically.";

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

for (const width of [1440, 390, 320]) {
  test(`Swarm explains worker holds, independent slots and deliberate drains at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 740 : 900 });
    await page.goto("/agents/swarm?scenario=swarm-holds&view=tree");
    const machines = page.getByRole("list", { name: "Machines" });
    const desktop = machines.getByRole("listitem").filter({ hasText: "desktop" });
    await expect(desktop).toContainText(`holding: local-2: ${disk}`, { timeout: 20_000 });
    await expect(machines).toContainText("Worker is draining");
    const tree = page.getByRole("region", { name: "Swarm tree" });
    await expect(tree.getByRole("button", { name: /^desktop,/ })).toContainText(`local-2: ${disk}`);
    await expect(tree.getByRole("button", { name: /^local-2,/ })).toContainText(disk);
    await expect(tree.getByRole("button", { name: /^local-1,/ })).not.toContainText("holding");
    await expect(tree.getByRole("button", { name: /^studio-1,/ })).toContainText("draining");
    await desktop.scrollIntoViewIfNeeded();
    await fits(page);
    await page.screenshot({ path: info.outputPath(`hold-tree-${width}.png`) });

    await page.getByRole("button", { name: "Board", exact: true }).click();
    const board = page.getByRole("region", { name: "Swarm board" });
    const worker = board.getByRole("button", { name: /^local-2/ });
    await expect(worker).toContainText(disk);
    await worker.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`hold-board-${width}.png`) });
    await worker.click();
    const pane = page.getByRole("complementary", { name: "Properties" });
    await expect(pane.getByText("Holding", { exact: true })).toBeVisible();
    await expect(pane.getByText(disk, { exact: true })).toBeVisible();
    await expect(pane.getByText(remedy, { exact: true })).toBeVisible();
    await fits(page);
    await page.screenshot({ path: info.outputPath(`hold-worker-${width}.png`) });
    await pane.getByRole("tab", { name: "Diagnostics" }).click();
    await expect(pane.getByText(disk, { exact: true })).toBeVisible();
    await pane.getByRole("button", { name: "Close worker details" }).click();
    await board.getByRole("button", { name: /^desktop/ }).click();
    await expect(pane).toContainText(`local-2: ${disk}`);
    await expect(pane).toContainText(remedy);
    expect((await pane.innerText()).split("Low disk space")).toHaveLength(2);
    await board.getByRole("button", { name: "Slot 2 holding, local-2" }).click();
    await expect(pane).toContainText(disk);
    await expect(pane).toContainText(remedy);
    await board.getByRole("button", { name: /^studio-1/ }).click();
    await expect(pane.getByText("Draining", { exact: true })).toBeVisible();
    await expect(pane).toContainText("start the worker again");
    await expect(pane).not.toContainText("Worker is draining");
    await expect(pane).not.toContainText("AQ resumes automatically");
    await fits(page);
    await page.screenshot({ path: info.outputPath(`hold-drain-${width}.png`) });

    await page.goto("/overview?scenario=swarm-holds");
    const capacity = page.getByRole("region", { name: "Capacity" });
    await expect(capacity.getByText(`desktop · local-2: ${disk} · +1 more`)).toBeVisible();
    await capacity.scrollIntoViewIfNeeded();
    await fits(page);
    await page.screenshot({ path: info.outputPath(`hold-overview-${width}.png`) });
  });
}
