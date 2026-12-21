import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  if (process.env.PREVIEW_ONLY) {
    await page.goto("/preview");
  } else {
    await page.goto("/");
    await page.getByRole("button", { name: "Department manager" }).click();
  }
  await page.getByRole("button", { name: "New request" }).click();
});

test("a manager can correct missing hiring details before continuing", async ({
  page,
}) => {
  await page.getByLabel("Job title").fill("   ");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Enter a job title.")).toBeVisible();
  await expect(page.getByLabel("Job title")).toBeFocused();
  await expect(page.getByText("Explain why you need to hire.")).toBeVisible();
  await expect(page.getByText("Choose a target date.")).toBeVisible();
  await expect(page.getByLabel("Department")).toHaveValue("Sales");
});

const next = (page: Page) =>
  page.getByRole("button", { name: "Continue" }).click();

async function hiringNeed(page: Page) {
  await page.getByLabel("Job title").fill("Account Manager");
  await page
    .getByLabel("Hiring justification")
    .fill(
      "Two new contracts in western Algeria require dedicated account coverage.",
    );
  await page.getByLabel("Target date").fill("2099-04-01");
}

test("each added location needs a unique name and a positive whole count", async ({
  page,
}) => {
  await hiringNeed(page);
  await page.getByLabel("Location 1", { exact: true }).fill("Oran");
  const count = page.getByLabel("Vacancies 1");
  for (const invalid of ["0", "-1", "1.5", ""]) {
    await count.fill(invalid);
    await next(page);
    await expect(
      page.getByText("Enter a whole number of 1 or more."),
    ).toBeVisible();
  }
  await count.fill("2");
  await page.getByRole("button", { name: "Add location" }).click();
  await next(page);
  await expect(page.getByText("Enter a location.")).toBeVisible();
  await page.getByLabel("Location 2", { exact: true }).fill(" oran  ");
  await next(page);
  await expect(
    page.getByText("This location is already listed."),
  ).toBeVisible();
  await page.getByLabel("Location 1", { exact: true }).fill("Tlemcen");
  await expect(page.getByText("This location is already listed.")).toBeHidden();
  await expect(page.getByRole("status")).toContainText("3");
  await page.getByRole("button", { name: "Remove location 2" }).click();
  await expect(page.getByRole("status")).toContainText("2");
  await next(page);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("Job title")).toHaveValue("Account Manager");
  await expect(page.getByLabel("Location 1", { exact: true })).toHaveValue(
    "Tlemcen",
  );
  await expect(count).toHaveValue("2");
});

const click = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();

test("preview incomplete fields and move between steps without losing input", async ({
  page,
}) => {
  await page.getByLabel("Job title").fill("Account Manager");
  await expect(page.getByLabel("Location 1", { exact: true })).toBeVisible();
  await click(page, "Review");
  await expect(page.getByText("Account Manager")).toBeVisible();
  await expect(
    page.getByText("Hiring justification is missing."),
  ).toBeVisible();
  await click(page, "Edit hiring need");
  await expect(page.getByLabel("Job title")).toHaveValue("Account Manager");
});
test("My requests keeps the unfinished request in the current tab", async ({
  page,
}) => {
  await hiringNeed(page);
  await page.getByLabel("Location 1", { exact: true }).fill("Oran");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "My requests" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page
    .getByRole("button", { name: /^Resume (preview|request)$/ })
    .click();
  await expect(page.getByLabel("Location 1", { exact: true })).toHaveValue(
    "Oran",
  );

  await expect(page.getByLabel("Job title")).toHaveValue("Account Manager");
});

async function add(page: Page, label: string, value: string) {
  const input = page.getByLabel(label, { exact: true });
  await input.fill(value);
  await input.press("Enter");
}
async function positions(page: Page) {
  await hiringNeed(page);
  await page.getByLabel("Location 1", { exact: true }).fill("Oran");
  await page.getByLabel("Vacancies 1").fill("2");
  await click(page, "Add location");
  await page.getByLabel("Location 2", { exact: true }).fill("Tlemcen");
  await next(page);
}

for (const width of [1366, 375])
  test(`review and revise structured Account Manager requirements at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await positions(page);
    await next(page);
    await expect(
      page.getByText("Describe the responsibilities."),
    ).toBeVisible();
    await expect(
      page.getByText("Enter the skills needed on day one."),
    ).toBeVisible();
    await add(page, "New responsibility", "Manage accounts and renewals.");
    await add(page, "Essential skills", "French, English, CRM");
    await page
      .getByLabel("Move CRM", { exact: true })
      .selectOption("trainable");
    await click(page, "Review");
    const review = page.getByRole("region", { name: "Request summary" });
    for (const text of [
      "Account Manager",
      "Sales",
      "Two new contracts",
      "April 1, 2099",
      "Oran",
      "2 vacancies",
      "Tlemcen",
      "1 vacancy",
      "3 vacancies",
      "Manage accounts",
      "French",
      "English",
      "Trainable skillsCRM",
    ])
      await expect(review).toContainText(text);
    await expect(
      page.getByRole("button", { name: /submit|save/i }),
    ).toHaveCount(process.env.PREVIEW_ONLY ? 0 : 2);
    await click(page, "Edit requirements");
    await add(page, "Preferred skills", "Three years in sales");
    await click(page, "Return to review");
    await expect(review).toContainText("Three years in sales");
    await click(page, "Edit hiring need");
    await page.getByLabel("Job title").fill("Senior Account Manager");
    await page.getByLabel("Vacancies 2").fill("2");
    await click(page, "Return to review");
    for (const text of ["Senior Account Manager", "CRM", "4 vacancies"])
      await expect(review).toContainText(text);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });

test("a manual grid retains its scoring guidance when a skill changes", async ({
  page,
}) => {
  await click(page, "Requirements");
  await add(page, "Essential skills", "French, English");
  await click(page, "Evaluation grid");
  await click(page, "Add criterion");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Skill" }).selectOption("French");
  await dialog
    .getByRole("textbox", { name: "Criterion", exact: true })
    .fill("Explains a contract in French");
  await dialog.getByLabel("Method").selectOption("Role-play");
  for (const [i, value] of [
    "Cannot explain terms",
    "Misses key clauses",
    "States main clauses",
    "Answers follow-ups",
    "Clarifies complex terms",
  ].entries())
    await dialog.getByLabel("Score " + (i + 1)).fill(value);
  await click(page, "Apply criterion");
  await expect(page.getByText("1 of 2 essential skills covered")).toBeVisible();
  await click(page, "Requirements");
  await page
    .getByLabel("Move French", { exact: true })
    .selectOption("trainable");
  await click(page, "Review");
  await expect(page.getByText(/French is trainable/)).toBeVisible();
  await page
    .getByText("Explains a contract in French", { exact: false })
    .first()
    .click();
  await expect(page.getByText(/Clarifies complex terms/)).toBeVisible();
  await click(page, "Edit evaluation grid");
  await click(page, "Edit criterion 1");
  await expect(dialog.getByRole("combobox", { name: "Skill" })).toHaveValue("");
  await dialog.getByRole("combobox", { name: "Skill" }).selectOption("English");
  await dialog
    .getByRole("textbox", { name: "Criterion", exact: true })
    .fill("Explains a contract in English");
  await click(page, "Apply criterion");
  await expect(page.getByText(/French is trainable/)).toHaveCount(0);
  await expect(page.getByText("1 of 1 essential skills covered")).toBeVisible();
});

test("guided answers are proposals and cannot overwrite a later manual change", async ({
  page,
}) => {
  await click(page, "Ask Doxa");
  await expect(page.getByText("Local guide")).toBeVisible();
  await page.getByLabel("Reply to Doxa").fill("Account Manager");
  await click(page, "Send reply");
  await expect(page.getByLabel("Job title")).toHaveValue("");
  await page.getByLabel("Job title").fill("Senior Account Manager");
  await expect(page.getByText(/changed since/)).toBeVisible();
  await click(page, "Dismiss suggestion");
  await click(page, "Skip for now");
  await click(page, "End chat");
  await expect(page.getByLabel("Job title")).toHaveValue(
    "Senior Account Manager",
  );
});

test("build a shared grid by chat, accept suggestions and continue manually on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await positions(page);
  await click(page, "Ask Doxa");
  const reply = async (text: string) => {
    await page.getByLabel("Reply to Doxa").fill(text);
    await click(page, "Send reply");
  };
  await reply("Manage accounts");
  await click(page, "Accept");
  await reply("French, English");
  await click(page, "Accept all");
  await click(page, "Close chat");
  await expect(page.getByLabel("Move French", { exact: true })).toBeAttached();
  await expect(page.getByLabel("Move English", { exact: true })).toBeAttached();
  await next(page);
  await click(page, "Build with Doxa");
  await reply("Handle a client call in French");
  await click(page, "Accept");
  await reply("Explain a contract in English");
  await click(page, "Accept");
  await expect(
    page.getByText(/All required information is covered/),
  ).toBeVisible();
  await click(page, "End chat");
  await expect(page.getByText("2 of 2 essential skills covered")).toBeVisible();
  await click(page, "Review request");
  await expect(page.getByText("Explain a contract in English")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("accept or dismiss pending suggestions directly in the form", async ({
  page,
}) => {
  await click(page, "Requirements");
  await click(page, "Ask Doxa");
  await page.getByLabel("Discuss a topic").selectOption("essential");
  await page.getByLabel("Reply to Doxa").fill("English, French");
  await click(page, "Send reply");
  await click(page, "Close chat");
  await click(page, "Accept English");
  await click(page, "Dismiss French");
  await expect(page.getByLabel("Move English", { exact: true })).toBeAttached();
  await expect(page.getByLabel("Move French", { exact: true })).toHaveCount(0);
});

test("flag a language in the duties without inventing an essential skill", async ({
  page,
}) => {
  await click(page, "Requirements");
  await add(page, "New responsibility", "Negotiate contracts in English.");
  await add(page, "Essential skills", "Negotiation");
  await expect(
    page.getByText(/English appears in the responsibilities/),
  ).toBeVisible();
  await expect(page.getByLabel("Move English", { exact: true })).toHaveCount(0);
  await add(page, "Preferred skills", "English");
  await expect(
    page.getByText(/English appears in the responsibilities/),
  ).toHaveCount(0);
});

test("the local guide helps with unknowns and clarifies relative dates", async ({
  page,
}) => {
  await click(page, "Ask Doxa");
  await page.getByLabel("Reply to Doxa").fill("I don't know");
  await click(page, "Send reply");
  await expect(
    page.getByText(/What problem should this person solve/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Accept", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Discuss a topic").selectOption("targetDate");
  await page.getByLabel("Reply to Doxa").fill("next month");
  await click(page, "Send reply");
  await expect(page.getByText(/Which exact date do you mean/)).toBeVisible();
  await click(page, "End chat");
  await expect(page.getByLabel("Target date")).toHaveValue("");
});

test("conflicting location suggestions require a choice", async ({ page }) => {
  await click(page, "Ask Doxa");
  await page.getByLabel("Discuss a topic").selectOption("vacancies");
  await page.getByLabel("Reply to Doxa").fill("Oran 2, oran 3");
  await click(page, "Send reply");
  await expect(page.getByText(/Choose one count/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept all" })).toHaveCount(0);
  await expect(page.getByLabel("Location 1", { exact: true })).toHaveValue("");
});

test("a manager can guide an additional preferred skill", async ({ page }) => {
  await click(page, "Requirements");
  await add(page, "Essential skills", "French");
  await add(page, "Preferred skills", "Negotiation");
  await click(page, "Evaluation grid");
  await click(page, "Build with Doxa");
  await page.getByLabel("Skill to evaluate").selectOption("Negotiation");
  await page.getByLabel("Reply to Doxa").fill("Handle price objections.");
  await click(page, "Send reply");
  await click(page, "Accept");
  await click(page, "End chat");
  await expect(
    page.getByRole("group").getByText("Negotiation", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("0 of 1 essential skills covered")).toBeVisible();
});

test("starting with the grid gathers an essential skill before drafting a criterion", async ({
  page,
}) => {
  await click(page, "Evaluation grid");
  await click(page, "Build with Doxa");
  await expect(page.getByLabel("Discuss a topic")).toHaveValue("essential");
  await page.getByLabel("Reply to Doxa").fill("French");
  await click(page, "Send reply");
  await click(page, "Accept");
  await expect(page.getByLabel("Skill to evaluate")).toHaveValue("French");
});

test("repeated scoring descriptions keep the review incomplete", async ({
  page,
}) => {
  await positions(page);
  await add(page, "New responsibility", "Manage renewals");
  await add(page, "Essential skills", "English");
  await next(page);
  await click(page, "Add criterion");
  await page
    .getByRole("textbox", { name: "Criterion", exact: true })
    .fill("Explain a contract");
  for (const [i, score] of [
    "No response",
    "Partial",
    "Clear",
    " CLEAR ",
    "Fluent",
  ].entries())
    await page.getByLabel("Score " + (i + 1)).fill(score);
  await click(page, "Apply criterion");
  await click(page, "Review request");
  await expect(page.getByText(/Use a distinct description/)).toBeVisible();
  await click(page, "Ask Doxa");
  await expect(page.getByText(/7 of 8 complete/)).toBeVisible();
  await click(page, "Fix evaluation grid");
  await expect(
    page.getByRole("heading", { name: "Evaluation grid" }),
  ).toBeVisible();
});
