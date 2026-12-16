import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const EVIDENCE = process.env.QUESTION_DISMISS_EVIDENCE;
const question = "Fixture: should the next release keep the previous routing defaults?";

for (const width of [1440, 390, 320]) {
  test(`supervisor question dismissal keeps answers available at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    await page.goto("/decisions?scenario=supervisor-questions");
    const dismissed = page.getByRole("button", { name: /^Dismissed/ });
    const list = page.getByRole("list", { name: /^(Agent|Dismissed) questions$/ });
    const entry = list.getByRole("link", { name: /previous routing defaults/ });
    const back = page.getByRole("link", { name: "All decisions" });
    const capture = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
      if (EVIDENCE) await page.screenshot({ path: `${EVIDENCE}/${name}-${width}.png` });
    };
    await expect(entry).toBeVisible();
    await capture("open");
    await expect(list.getByRole("listitem")).toHaveCount(3);
    await entry.click();
    await expect(page.locator("[data-question-text]")).toHaveText(question);
    const button = page.getByRole("button", { name: "Dismiss for me" });
    const draft = page.getByRole("textbox", { name: "Answer" });
    await draft.fill("Fixture draft");
    await button.scrollIntoViewIfNeeded();
    await capture("question");
    await button.click();
    await expect(page.getByText("Dismissed for you. No answer was sent.")).toBeVisible();
    await expect(draft).toHaveValue("Fixture draft");
    if (width < 768) await back.click();
    await expect(entry).toHaveCount(0);
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await dismissed.click();
    await expect(entry).toBeVisible();
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await capture("dismissed");
    await entry.click();
    await expect(button).toHaveCount(0);
    await expect(draft).toBeEnabled();
    if (width !== 320) expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);
    if (width < 768) {
      await back.click();
      await expect(dismissed).toHaveAttribute("aria-pressed", "true");
      await entry.click();
    }
    await draft.fill("Fixture answer");
    await page.getByRole("button", { name: "Send answer" }).click();
    await expect(page.locator("[data-question-answer]")).toHaveText("Fixture answer");
    await expect(page.getByText("Delivered to the supervisor’s inbox.")).toBeVisible();
    if (width < 768) await back.click();
    await expect(page.getByText("No dismissed questions")).toBeVisible();
    await page.getByRole("button", { name: /^Resolved/ }).click();
    await expect(entry).toBeVisible();
    await entry.click();
    await expect(page.locator("[data-question-answer]")).toHaveText("Fixture answer");
    await expect(button).toHaveCount(0);
  });
}
