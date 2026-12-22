import { fillPosting, fillRubric, submitPreparation } from "./preparation";
import { expect, test } from "@playwright/test";

test.skip(!!process.env.PREVIEW_ONLY, "Requires sign-in and a database");

import {
  click,
  signIn,
  as,
  add,
  uniqueTitle,
  row,
  saved,
  hiringNeed,
  requirements,
} from "./staffing";
test("a manager reopens a draft after sign-in, corrects it and submits it to HR", async ({
  page,
  browser,
}) => {
  const title = uniqueTitle();
  await signIn(page, "Department manager");
  await hiringNeed(page, title);
  await page.getByLabel("Vacancies 2").fill("0");
  await click(page, "Requirements");
  await add(page, "Essential skills", "French, English");
  await add(page, "Trainable skills", "CRM");
  await click(page, "Save draft");
  await saved(page);
  await click(page, "Sign out");

  const hr = await as(browser, "HR director");
  await expect(row(hr, title)).toHaveCount(0);

  await signIn(page, "Department manager");
  await expect(row(page, title)).toContainText("Draft");
  await row(page, title).click();
  await expect(page.getByLabel("Location 1", { exact: true })).toHaveValue(
    "Oran",
  );
  await expect(page.getByLabel("Vacancies 1")).toHaveValue("2");
  await expect(page.getByLabel("Location 2", { exact: true })).toHaveValue(
    "Tlemcen",
  );
  await expect(page.getByLabel("Vacancies 2")).toHaveValue("0");
  await expect(page.getByLabel("Target date")).toHaveValue("2099-04-01");

  // The server refuses the zero count and the missing duties.
  await click(page, "Review");
  await click(page, "Submit to HR");
  const problem = page.getByRole("alert").filter({ hasText: "not sent to HR" });
  await expect(problem).toContainText("Enter a whole number of 1 or more.");
  await expect(problem).toContainText("Describe the responsibilities.");
  await expect(page.getByLabel("Vacancies 2")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await hr.reload();
  await expect(row(hr, title)).toHaveCount(0);

  await page.getByLabel("Vacancies 2").fill("1");
  await expect(page.getByLabel("Vacancies 2")).toHaveAttribute(
    "aria-invalid",
    "false",
  );
  await click(page, "Requirements");
  await expect(
    page.getByRole("alert").filter({ hasText: "responsibilities" }),
  ).toBeVisible();
  await expect(page.getByLabel("Move CRM", { exact: true })).toHaveValue(
    "trainable",
  );
  await add(page, "New responsibility", "Manage accounts and renewals.");
  await click(page, "Review");
  await click(page, "Submit to HR");

  for (const reader of [page, hr]) {
    if (reader === hr) {
      await hr.reload();
      await row(hr, title).click();
    }
    await expect(reader.getByRole("heading", { name: title })).toBeVisible();
    await expect(reader.getByText(/Submitted to HR by Nassim/)).toContainText(
      "Revision 1",
    );
    const summary = reader.getByRole("region", { name: "Request summary" });
    for (const text of [
      "Oran2 vacancies",
      "Tlemcen1 vacancy",
      "Total3 vacancies",
      "April 1, 2099",
      "Manage accounts and renewals.",
      "Trainable skillsCRM",
    ])
      await expect(summary).toContainText(text);
    await expect(
      reader.getByRole("button", { name: /^(Edit|Save|Submit)/ }),
    ).toHaveCount(0);
  }
  // Refresh keeps the submitted revision open. The list agrees on return.
  await page.reload();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await page.goto("/workspace");
  await expect(row(page, title)).toContainText("Submitted by Nassim");
  await row(page, title).click();
  await expect(page.getByText(/Submitted to HR by Nassim/)).toBeVisible();

  // The command palette opens the form even while a submitted request is shown.
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("option", { name: /New staffing request/ }).click();
  await expect(page.getByLabel("Job title")).toHaveValue("");

  // The submission is in HR's audit log once, without its content.
  await hr.goto("/workspace/audit?record=" + encodeURIComponent(title));
  const events = hr
    .getByRole("list", { name: "Recorded events" })
    .getByRole("listitem");
  await expect(events).toHaveCount(1);
  await expect(events).toContainText("Staffing request submitted");
  await expect(events).toContainText("Nassim, Department manager");
  await expect(events).toContainText("revision 1");
  await hr.context().close();
});

test("a stale tab cannot overwrite a newer draft and can keep its entries", async ({
  page,
}) => {
  const title = uniqueTitle();
  await signIn(page, "Department manager");
  await hiringNeed(page, title);
  await click(page, "Save draft");
  await saved(page);
  const stale = await page.context().newPage();
  await stale.goto("/workspace");
  await row(stale, title).click();
  await expect(stale.getByLabel("Job title")).toHaveValue(title);

  await page.getByLabel("Job title").fill(title + " Oran");
  await click(page, "Save draft");
  await saved(page);
  await stale.getByLabel("Job title").fill(title + " Tlemcen");
  await click(stale, "Save draft");
  await expect(stale.getByText(/changed in another tab/)).toBeVisible();
  await expect(stale.getByLabel("Job title")).toHaveValue(title + " Tlemcen");
  await click(stale, "Save as a new draft");
  await saved(stale);
  await page.goto("/workspace");
  await expect(row(page, title + " Oran")).toHaveCount(1);
  await expect(row(page, title + " Tlemcen")).toHaveCount(1);
});

test("an expired session keeps the entries and the save can be retried", async ({
  page,
}) => {
  const title = uniqueTitle();
  await signIn(page, "Department manager");
  await hiringNeed(page, title);
  const cookies = await page.context().cookies();
  await page.context().clearCookies();
  await click(page, "Save draft");
  await expect(page.getByText(/Your session expired/)).toBeVisible();
  await expect(page.getByLabel("Job title")).toHaveValue(title);
  await page.context().addCookies(cookies);
  await click(page, "Save draft");
  await saved(page);
  await page.getByRole("link", { name: "My requests" }).click();
  await expect(row(page, title)).toHaveCount(1);
});

test("unsaved edits survive leaving the form and opening a submitted request", async ({
  page,
}) => {
  const submitted = uniqueTitle();
  const title = uniqueTitle();
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page, "Department manager");
  await hiringNeed(page, submitted);
  await requirements(page);
  await click(page, "Review");
  await click(page, "Submit to HR");
  await expect(page.getByText(/Submitted to HR by Nassim/)).toBeVisible();
  await click(page, "Back to requests");
  await hiringNeed(page, title);
  await click(page, "Back");
  await expect(page.getByText(title + " has unsaved changes.")).toBeVisible();
  await row(page, submitted).click();
  await click(page, "Back to requests");
  await click(page, "Resume request");
  await expect(page.getByLabel("Job title")).toHaveValue(title);
  await expect(page.getByLabel("Location 2", { exact: true })).toHaveValue(
    "Tlemcen",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
});

for (const role of ["HR director", "Recruiter", "Candidate"])
  test(`${role} has no way to write a staffing request`, async ({ page }) => {
    await signIn(page, role);
    const token = (await page.context().cookies()).find(
      ({ name }) => name === "doxa-session",
    )!.value;
    const url =
      "http://127.0.0.1:8080/v1/staffing-requests/" + crypto.randomUUID();
    const headers = { Authorization: "Bearer " + token };
    const data = {
      version: 0,
      content: {
        jobTitle: "Denied",
        department: "",
        justification: "",
        targetDate: "",
        vacancies: [],
        responsibilities: [],
        essential: [],
        preferred: [],
        trainable: [],
        criteria: [],
      },
    };
    expect((await page.request.put(url, { headers, data })).status()).toBe(403);
    const submit = await page.request.post(url + "/submit", {
      headers,
      data: { version: 1 },
    });
    expect(submit.status()).toBe(403);
    expect((await page.request.get(url, { headers })).status()).toBe(
      role !== "Candidate" ? 404 : 403,
    );
    await expect(page.getByRole("button", { name: "New request" })).toHaveCount(
      0,
    );
  });

test("HR clarifies a skill, compares the reply and releases only approved needs", async ({
  page,
  browser,
}) => {
  const title = uniqueTitle();
  const question =
    "Does the candidate need CRM experience on their first day, or can we provide training after hiring?";
  const reply =
    "CRM experience can be taught during onboarding. I have moved it to trainable skills.";
  await signIn(page, "Department manager");
  await hiringNeed(page, title);
  await page
    .getByLabel("Hiring justification")
    .fill(
      "Two new contracts in western Algeria require dedicated account management.",
    );
  await page.getByLabel("Vacancies 2").fill("0");
  await click(page, "Save draft");
  await saved(page);
  await page.goto("/workspace");
  await row(page, title).click();
  await click(page, "Review");
  await click(page, "Submit to HR");
  const problem = page.getByRole("alert").filter({ hasText: "not sent to HR" });
  await expect(problem).toContainText("Enter a whole number");
  await expect(problem).toContainText("Describe the responsibilities");
  await page.getByLabel("Vacancies 2").fill("1");
  await click(page, "Requirements");
  for (const duty of [
    "Manage client relationships.",
    "Conduct quarterly business reviews.",
    "Coordinate contract renewals.",
  ])
    await add(page, "New responsibility", duty);
  await add(page, "Essential skills", "French, English, CRM experience");
  await click(page, "Review");
  await click(page, "Submit to HR");
  await expect(page.getByText(/Submitted to HR by/)).toBeVisible();
  const hr = await as(browser, "HR director");
  await row(hr, title).click();
  await click(hr, "Ask about Essential skills");
  await hr.getByLabel("Question for manager").fill(question);
  await click(hr, "Send question");
  await expect(hr.getByRole("dialog")).not.toBeVisible();
  await expect(hr.getByText(question, { exact: true })).toBeVisible();
  const recruiter = await as(browser, "Recruiter");
  await expect(row(recruiter, title)).toHaveCount(0);
  await page.goto("/workspace");
  await expect(row(page, title)).toContainText("Clarification requested");
  await expect(row(page, title)).toContainText("Active · Reply to HR");
  await row(page, title).click();
  await page.reload();
  await expect(page.getByText(question, { exact: true })).toBeVisible();
  await page
    .getByLabel("Move CRM experience", { exact: true })
    .selectOption("trainable");
  await page.getByLabel("Reply to HR").fill(reply);
  await click(page, "Save draft");
  await saved(page);
  await hr.reload();
  await expect(hr.getByText(question)).toBeVisible();
  await expect(hr.getByText(reply)).toHaveCount(0);
  await page.goto("/workspace");
  await row(page, title).click();
  await expect(page.getByLabel("Reply to HR")).toHaveValue(reply);
  await click(page, "Review");
  await click(page, "Resubmit to HR");
  await expect(page.getByText(/Submitted to HR by/)).toContainText(
    "Revision 2",
  );
  await hr.goto("/workspace");
  await expect(
    page.getByRole("status").filter({ hasText: "Resubmitted" }),
  ).toContainText("HR director");
  await expect(row(hr, title)).toContainText("Resubmitted");
  await row(hr, title).click();
  await expect(hr.getByText(reply)).toBeVisible();
  await expect(hr.getByLabel("Before revision 1")).toContainText(
    "CRM experience",
  );
  await expect(hr.getByLabel("After revision 2")).toContainText(
    "Trainable skillsCRM experience",
  );
  await click(hr, "Approve");
  await hr.getByLabel("Rationale").fill("New contracts justify three hires.");
  await click(hr, "Confirm approval");
  await expect(hr.getByRole("dialog")).not.toBeVisible();
  await expect(
    hr.getByText("New contracts justify three hires."),
  ).toBeVisible();
  for (const p of [hr, page, recruiter]) {
    await p.goto("/workspace");
    await expect(row(p, title)).toHaveCount(1);
    await expect(row(p, title)).toContainText("Approved");
    await row(p, title).click();
    await expect(p.getByText(/Submitted to HR by/)).toContainText("Revision 2");
    await expect(p.getByLabel("Request summary")).toContainText(
      "Total3 vacancies",
    );
    if (p === page) {
      await expect(p.getByLabel("Progress")).toContainText("Sent to recruiter");
      await expect(p.getByLabel("Progress")).toContainText("Revision 2");
      await expect(p.getByLabel("Progress")).toContainText(
        "Clarification requested",
      );
    }
    if (p !== recruiter) await expect(p.getByText(question)).toBeVisible();
  }
  await hr.goto("/workspace/audit?record=" + encodeURIComponent(title));
  await expect(
    hr.getByRole("list", { name: "Recorded events" }).getByRole("listitem"),
  ).toHaveCount(6);
  const denied = uniqueTitle();
  await page.goto("/workspace");
  await hiringNeed(page, denied);
  await requirements(page);
  await click(page, "Review");
  await click(page, "Submit to HR");
  await expect(page.getByText(/Submitted to HR by/)).toBeVisible();
  await hr.goto("/workspace");
  await row(hr, denied).click();
  await click(hr, "Deny");
  await hr.getByLabel("Rationale").fill("Budget already allocated.");
  await click(hr, "Confirm denial");
  await expect(hr.getByRole("dialog")).not.toBeVisible();
  await expect(hr.getByText("Budget already allocated.")).toBeVisible();
  await page.goto("/workspace");
  await expect(row(page, denied)).toContainText("Closed");
  await row(page, denied).click();
  await expect(page.getByText("Budget already allocated.")).toBeVisible();
  await recruiter.goto("/workspace");
  await expect(row(recruiter, denied)).toHaveCount(0);
  await hr.context().close();
  await recruiter.context().close();
});

test("tracking keeps site counts and the dated handoff across manager sessions", async ({
  page,
  browser,
}) => {
  const title = uniqueTitle();
  await signIn(page, "Department manager");
  await hiringNeed(page, title);
  await requirements(page);
  await click(page, "Review");
  await click(page, "Submit to HR");
  await expect(page.getByText(/Submitted to HR by/)).toBeVisible();
  await click(page, "Back to requests");
  await expect(row(page, title)).toContainText("Oran × 2");
  await expect(row(page, title)).toContainText("Tlemcen × 1");
  await expect(row(page, title)).toContainText("HR director");
  await page.getByLabel("Filter requests").selectOption("draft");
  await expect(row(page, title)).toHaveCount(0);
  await page.getByLabel("Filter requests").selectOption("submitted");
  await row(page, title).click();
  await expect(page).toHaveURL(/request=[a-f0-9-]+/);
  const url = page.url();
  await page.goBack();
  await expect(row(page, title)).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const manager = await as(browser, "Department manager");
  await manager.setViewportSize({ width: 320, height: 760 });
  await manager.goto(url);
  await expect(manager.getByLabel("Request summary")).toContainText(
    "Total3 vacancies",
  );
  await expect(
    manager.getByRole("status").filter({ hasText: "HR director" }),
  ).toBeVisible();
  expect(
    await manager.evaluate(() => document.documentElement.scrollWidth),
  ).toBe(320);
  await manager.goto("/workspace?request=" + crypto.randomUUID());
  await expect(
    manager.getByRole("alert").filter({ hasText: "not available" }),
  ).toBeVisible();
  await manager.context().close();
});

test("reopening a saved draft from the list reads the latest manager session", async ({
  page,
  browser,
}) => {
  const title = uniqueTitle();
  await signIn(page, "Department manager");
  await hiringNeed(page, title);
  await click(page, "Save draft");
  await saved(page);
  const other = await as(browser, "Department manager");
  await other.goto(page.url());
  await expect(other.getByLabel("Job title")).toHaveValue(title);
  await click(page, "Back");
  const longTitle = title + " <Sales> " + "A".repeat(120);
  await other.getByLabel("Job title").fill(longTitle);
  await click(other, "Save draft");
  await saved(other);
  await other.context().close();
  await row(page, title).click();
  await expect(page.getByLabel("Job title")).toHaveValue(longTitle);
  await click(page, "Back");
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(row(page, longTitle)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});
for (const carried of [true, false])
  test(
    "a recruiter and manager author a posting and rubric independently " +
      (carried ? "with a preliminary grid" : "from scratch"),
    async ({ page, browser }) => {
      const title = uniqueTitle();
      await signIn(page, "Department manager");
      await hiringNeed(page, title);
      await page.getByLabel("Vacancies 2").fill("1");
      await requirements(page);
      const dialog = page.getByRole("dialog");
      if (carried) {
        await click(page, "Evaluation grid");
        await click(page, "Add criterion");

        await dialog
          .getByRole("combobox", { name: "Skill" })
          .selectOption("French");
        await dialog
          .getByRole("textbox", { name: "Criterion", exact: true })
          .fill("Describe a contract");
        await dialog.getByLabel("Score 1").fill("Cannot summarize terms");
        await click(page, "Apply criterion");
      }
      await click(page, "Review");
      await click(page, "Submit to HR");
      await expect(page.getByText(/Submitted to HR by/)).toBeVisible();
      const hr = await as(browser, "HR director");
      await row(hr, title).click();
      await click(hr, "Approve");
      await hr.getByLabel("Rationale").fill("Contracts confirmed.");
      await click(hr, "Confirm approval");
      await expect(hr.getByRole("dialog")).not.toBeVisible();
      const recruiter = await as(browser, "Recruiter");
      await row(recruiter, title).click();
      await recruiter.getByRole("link", { name: "Open posting" }).click();
      await recruiter.getByLabel("Job description").fill("Customer support");
      await click(recruiter, "Save draft");
      await saved(recruiter);
      await recruiter.reload();
      await expect(recruiter.getByLabel("Job description")).toHaveValue(
        "Customer support",
      );
      await fillPosting(recruiter);
      await submitPreparation(recruiter);
      await page.goto(recruiter.url());
      if (carried) {
        await click(page, "Edit criterion 1");
        await expect(dialog.getByLabel("Score 1")).toHaveValue(
          "Cannot summarize terms",
        );
        await click(page, "Close editor");
      } else
        await expect(
          page.getByRole("button", { name: /Edit criterion/ }),
        ).toHaveCount(0);
      await fillRubric(page);
      await click(page, "Save draft");
      await saved(page);
      await page.reload();
      await expect(page.getByText("Explain a renewal in French")).toBeVisible();
      await page.locator(".criteria summary:visible").first().click();
      await expect(
        page
          .getByText("Unable to assess", { exact: true })
          .filter({ visible: true }),
      ).toBeVisible();
      await submitPreparation(page);
      await hr.goto(page.url());
      await expect(
        hr.getByText("Ready for HR review", { exact: true }),
      ).toBeVisible();
      await expect(
        hr.getByText("Reach experienced account managers."),
      ).toBeVisible();
      await expect(hr.getByText("Cover letter", { exact: true })).toBeVisible();
      await expect(hr.getByText("Explain a renewal in English")).toBeVisible();
      await recruiter.context().close();
      await hr.context().close();
    },
  );
