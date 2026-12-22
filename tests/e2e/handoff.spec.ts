import { expect, test, type Page } from "@playwright/test";
import {
  as,
  click,
  signIn,
  hiringNeed,
  add,
  saved,
  requirements,
} from "./staffing";
import { fillPosting, fillRubric, submitPreparation } from "./preparation";

test.skip(!!process.env.PREVIEW_ONLY, "Needs authenticated accounts");

async function get(page: Page, path: string) {
  const session = (await page.context().cookies()).find(
    (c) => c.name === "doxa-session",
  )!;
  return page.request.get("http://127.0.0.1:8080/v1/" + path, {
    headers: { Authorization: "Bearer " + session.value },
  });
}

async function tasks(page: Page, id: string) {
  const response = await get(page, "inbox");
  expect(response.status()).toBe(200);
  const { items } = await response.json();
  return items
    .filter((item: { request_id: string }) => item.request_id === id)
    .map((item: { action: string }) => item.action);
}

async function openTask(page: Page, id: string) {
  await page.goto("/workspace?view=inbox");
  const task = page.locator('main a[href*="' + id + '"]');
  await expect(task).toHaveCount(1);
  await expect(task).toContainText("Account Manager");
  await task.click();
}

for (const first of ["posting", "rubric"])
  test(
    "Three vacancies in Sales, " + first + " submitted first",
    async ({ browser, page }) => {
      test.setTimeout(150000);
      await signIn(page, "Department manager");
      const hr = await as(browser, "HR director");
      const recruiter = await as(browser, "Recruiter");
      await hiringNeed(page, "Account Manager");
      await page
        .getByLabel("Hiring justification")
        .fill(
          "Two new contracts in western Algeria require dedicated account management.",
        );
      await click(page, "Requirements");
      for (const duty of [
        "Manage client relationships.",
        "Conduct quarterly business reviews.",
        "Coordinate contract renewals.",
      ])
        await add(page, "New responsibility", duty);
      await add(page, "Essential skills", "French, English, CRM experience");
      await click(page, "Evaluation grid");
      await click(page, "Add criterion");
      const dialog = page.getByRole("dialog");
      await dialog
        .getByRole("combobox", { name: "Skill" })
        .selectOption("French");
      await dialog
        .getByRole("textbox", { name: "Criterion", exact: true })
        .fill("Explains a contract in French");
      await dialog.getByLabel("Method").selectOption("Role-play");
      for (const [index, text] of [
        "Cannot explain terms",
        "Misses key clauses",
        "States main clauses",
        "Answers follow-ups",
        "Clarifies complex terms",
      ].entries())
        await dialog.getByLabel("Score " + (index + 1)).fill(text);
      await click(page, "Apply criterion");
      await click(page, "Save draft");
      await saved(page);
      await expect(page).toHaveURL(/request=[a-f0-9-]+/);
      const url = page.url();
      const id = new URL(url).searchParams.get("request")!;
      const path = "staffing-requests/" + id;
      const preparation = path + "/preparation";
      await page.reload();
      await expect(page.getByLabel("Job title")).toHaveValue("Account Manager");
      await click(page, "Review");
      await click(page, "Submit to HR");
      await expect(page.getByLabel("Request summary")).toContainText(
        "Total3 vacancies",
      );
      expect((await get(recruiter, preparation)).status()).toBe(404);
      await openTask(hr, id);
      await click(hr, "Ask about Essential skills");
      await hr
        .getByLabel("Question for manager")
        .fill(
          "Does the candidate need CRM experience on their first day, or can we provide training after hiring?",
        );
      await click(hr, "Send question");
      await expect(hr.getByRole("dialog")).toHaveCount(0);
      await expect(
        hr.getByLabel("Progress").getByText(/Does the candidate need CRM/),
      ).toBeVisible();
      expect(await tasks(hr, id)).toEqual([]);
      expect(await tasks(recruiter, id)).toEqual([]);
      await openTask(page, id);
      await page
        .getByLabel("Move CRM experience", { exact: true })
        .selectOption("trainable");
      const reply =
        "CRM experience can be taught during onboarding. I have moved it to trainable skills.";
      await page.getByLabel("Reply to HR").fill(reply);
      await click(page, "Save draft");
      await saved(page);
      await page.reload();
      await expect(page.getByLabel("Reply to HR")).toHaveValue(reply);
      const privateView = await (await get(hr, path)).json();
      expect(privateView.reply).toBeNull();
      expect(privateView.content.essential).toContain("CRM experience");
      await click(page, "Review");
      await click(page, "Resubmit to HR");
      await expect(page.getByText(/Submitted to HR by/)).toContainText(
        "Revision 2",
      );
      expect(await tasks(page, id)).toEqual([]);
      await openTask(hr, id);
      await expect(hr.getByLabel("Before revision 1")).toContainText(
        "CRM experience",
      );
      await expect(hr.getByLabel("After revision 2")).toContainText(
        "Trainable skillsCRM experience",
      );
      await click(hr, "Approve");
      await hr
        .getByLabel("Rationale")
        .fill("Three hires cover both contracts.");
      await click(hr, "Confirm approval");
      await expect(hr.getByRole("dialog")).toHaveCount(0);
      await expect(
        hr
          .getByLabel("Progress")
          .getByText("Three hires cover both contracts."),
      ).toBeVisible();
      expect(await tasks(hr, id)).toEqual([]);
      const approved = await (await get(hr, path)).json();
      await openTask(recruiter, id);
      await recruiter
        .getByLabel("Job description")
        .fill("Manage accounts in Oran and Tlemcen.");
      await click(recruiter, "Save draft");
      await saved(recruiter);
      await recruiter.reload();
      await expect(recruiter.getByLabel("Job description")).toHaveValue(
        "Manage accounts in Oran and Tlemcen.",
      );
      await fillPosting(recruiter);
      await openTask(page, id);
      await expect(
        page
          .getByText("Explains a contract in French")
          .filter({ visible: true })
          .first(),
      ).toBeVisible();
      await fillRubric(page);
      await click(page, "Save draft");
      await saved(page);
      await page.reload();
      await expect(
        page.getByText("Explain a renewal in English").first(),
      ).toBeVisible();
      const order = first === "posting" ? [recruiter, page] : [page, recruiter];
      await submitPreparation(order[0]);
      expect(await tasks(order[0], id)).toEqual([]);
      expect(await tasks(order[1], id)).toHaveLength(1);
      await submitPreparation(order[1]);
      for (const [actor, role] of [
        [page, "Department manager"],
        [hr, "HR director"],
        [recruiter, "Recruiter"],
      ] as const) {
        await actor.reload();
        await click(actor, "Sign out");
        await expect(actor.getByLabel("Email address")).toBeVisible();
        await signIn(actor, role);
        // Only HR has the next step, to review the launch.
        expect(await tasks(actor, id)).toEqual(actor === hr ? ["launch"] : []);
      }
      const result = await (await get(hr, preparation)).json();
      expect(result).toMatchObject({
        revision: 2,
        approved: approved.content,
        posting_submitted: true,
        rubric_submitted: true,
      });
      expect(
        result.rubric.map((c: { skill: string }) => c.skill).sort(),
      ).toEqual(["English", "French"]);
      expect(result.posting.channels).toContainEqual({
        channel: "Job boards",
        reason: "Reach experienced account managers.",
      });
      const { events } = await (
        await get(hr, "audit/events?record=" + id)
      ).json();
      for (const [kind, actor_role] of [
        ["posting", "recruiter"],
        ["rubric", "manager"],
      ]) {
        const submissions = events.filter(
          (e: { action: string }) =>
            e.action === "staffing_request." + kind + "_submitted",
        );
        expect(submissions).toHaveLength(1);
        expect(submissions[0]).toMatchObject({
          actor_role,
          revision: 2,
          resource_id: id,
          campaign_id: null,
        });
      }
      const tracked = await (await get(page, path)).json();
      expect(tracked.content).toEqual(approved.content);
      expect(tracked.posting_submitted_at).toBeTruthy();
      expect(tracked.rubric_submitted_at).toBeTruthy();
      await page.goto(url);
      await expect(page.getByLabel("Request summary")).toContainText(
        "Total3 vacancies",
      );
      await expect(
        page.getByText(/ready for HR review/i).first(),
      ).toBeVisible();
      await hr.context().close();
      await recruiter.context().close();
    },
  );

test("denial closes the review without creating preparation work", async ({
  page,
  browser,
}) => {
  await signIn(page, "Department manager");
  await hiringNeed(page, "Account Manager");
  await requirements(page);
  await click(page, "Review");
  await click(page, "Submit to HR");
  await expect(page.getByText(/Submitted to HR by/)).toBeVisible();
  const id = new URL(page.url()).searchParams.get("request")!;
  const hr = await as(browser, "HR director");
  await openTask(hr, id);
  await click(hr, "Deny");
  const reason = "Expansion funding was deferred.";
  await hr.getByLabel("Rationale").fill(reason);
  await click(hr, "Confirm denial");
  await expect(hr.getByRole("dialog")).toHaveCount(0);
  await expect(hr.getByLabel("Progress").getByText(reason)).toBeVisible();
  await page.reload();
  await expect(page.getByText(reason)).toBeVisible();
  await expect(page.getByText(/Closed/).first()).toBeVisible();
  const recruiter = await as(browser, "Recruiter");
  for (const actor of [page, hr, recruiter]) {
    expect(await tasks(actor, id)).toEqual([]);
    expect(
      (await get(actor, "staffing-requests/" + id + "/preparation")).status(),
    ).toBe(404);
  }
  await hr.context().close();
  await recruiter.context().close();
});
