import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Creator-defined decision choices on the labelled `?scenario=question-choices` fixtures
 * (src/mocks/questions.ts, PROPOSED contracts/proposed/question-options.md): the three-choice
 * question on Decisions and on its linked exact Results revision, and a linked legacy question.
 * Set CHOICES_EVIDENCE_DIR to keep screenshots.
 */
const EVIDENCE = process.env.CHOICES_EVIDENCE_DIR;
const CHOICE = "00000000-0000-4000-8000-000000002564";
const RESULT = `/results/00000000-0000-4000-8000-000000000030/revisions/${"1e".repeat(32)}`;
const LEGACY_RESULT = `/results/00000000-0000-4000-8000-000000000031/revisions/${"1f".repeat(32)}`;
const LABELS = ["Restore branch", "Publish on a new branch", "Drop change"];

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
}

for (const [name, viewport] of [["desktop-1440", { width: 1440, height: 900 }], ["phone-390", { width: 390, height: 844 }]] as const) {
  test.describe(name, () => {
    test.use({ viewport });

    test("Decisions: the middle choice is recorded in one click and shown as confirmed", async ({ page }) => {
      await page.goto(`/decisions/${CHOICE}?scenario=question-choices&kind=question`);
      const group = page.getByRole("group", { name: "Choices" });
      await expect(group.getByRole("button")).toHaveText(LABELS);
      await noOverflow(page);
      expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);
      if (EVIDENCE) await page.screenshot({ path: `${EVIDENCE}/decisions-choices-${name}.png`, fullPage: true });

      const requests: string[] = [];
      page.on("request", r => { if (r.url().endsWith("/api/v1/actions") && r.method() === "POST") requests.push(r.postData() ?? ""); });
      await group.getByRole("button", { name: "Publish on a new branch" }).click();
      await expect(page.locator("[data-question-answer]")).toHaveText("Publish on a new branch");
      await expect(page.locator("[data-question-answer]")).toHaveAttribute("data-selected-option-id", "publish_new_branch");
      await expect(page.getByText(/Confirmed by AQ/)).toBeVisible();
      await expect(group).toHaveCount(0);
      expect(requests).toHaveLength(1);
      expect(JSON.parse(requests[0]!).payload).toMatchObject({ expected_revision: "1", option_id: "publish_new_branch" });
      expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);
      if (EVIDENCE) await page.screenshot({ path: `${EVIDENCE}/decisions-confirmed-${name}.png`, fullPage: true });
    });

    test("Results: the linked revision answers with buttons beside comments, and Decisions shows the same recorded choice", async ({ page }) => {
      await page.goto(`${RESULT}?scenario=question-choices`);
      const section = page.getByRole("region", { name: "Decision needed on this revision" });
      await expect(section.getByRole("group", { name: "Choices" }).getByRole("button")).toHaveText(LABELS);
      await noOverflow(page);
      expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);
      if (EVIDENCE) await page.screenshot({ path: `${EVIDENCE}/results-choices-${name}.png`, fullPage: true });

      await section.getByRole("button", { name: "Publish on a new branch" }).click();
      const done = page.getByRole("region", { name: "Decision recorded on this revision" });
      await expect(done.locator("[data-question-answer]")).toHaveText("Publish on a new branch");
      await expect(done.getByText(/Confirmed by AQ/)).toBeVisible();
      if (EVIDENCE) await page.screenshot({ path: `${EVIDENCE}/results-confirmed-${name}.png`, fullPage: true });

      // Commenting continues on the same revision (desktop side pane; phone comments sheet).
      if (name === "phone-390") await page.getByRole("button", { name: /^Comments/ }).click();
      const discussion = name === "phone-390" ? page.getByRole("dialog", { name: "Result comments" }) : page.getByRole("complementary", { name: "Discussion" });
      await discussion.getByRole("textbox", { name: "Comment" }).fill("Fixture: published on a new branch, thanks.");
      await discussion.getByRole("button", { name: "Post comment" }).click();
      await expect(discussion.getByText("Fixture: published on a new branch, thanks.", { exact: true })).toBeVisible();
      if (name === "phone-390") await discussion.getByRole("button", { name: "Close comments" }).click();

      await done.getByRole("link", { name: "Open in Decisions" }).click();
      await expect(page).toHaveURL(new RegExp(`/decisions/${CHOICE}\\?.*kind=question`));
      await expect(page.locator("[data-question-panel], [data-question]").locator("[data-question-answer]")).toHaveText("Publish on a new branch");
    });

    test("Results: a linked legacy question keeps the free-text answer", async ({ page }) => {
      await page.goto(`${LEGACY_RESULT}?scenario=question-choices`);
      const section = page.getByRole("region", { name: "Decision needed on this revision" });
      await expect(section.getByRole("group", { name: "Choices" })).toHaveCount(0);
      await section.getByRole("textbox", { name: "Answer" }).fill("Fixture: ship as is.");
      await section.getByRole("button", { name: "Send answer" }).click();
      await expect(page.getByRole("region", { name: "Decision recorded on this revision" }).locator("[data-question-answer]")).toHaveText("Fixture: ship as is.");
      await noOverflow(page);
      if (EVIDENCE) await page.screenshot({ path: `${EVIDENCE}/results-legacy-${name}.png`, fullPage: true });
    });
  });
}
