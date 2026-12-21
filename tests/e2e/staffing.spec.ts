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
  await page.getByLabel("Target date").fill("2027-04-01");
  await next(page);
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
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("Job title")).toHaveValue("Account Manager");
  await next(page);
  await expect(page.getByLabel("Location 1", { exact: true })).toHaveValue(
    "Tlemcen",
  );
  await expect(count).toHaveValue("2");
});

async function positions(page: Page) {
  await hiringNeed(page);
  await page.getByLabel("Location 1", { exact: true }).fill("Oran");
  await page.getByLabel("Vacancies 1").fill("2");
  await page.getByRole("button", { name: "Add location" }).click();
  await page.getByLabel("Location 2", { exact: true }).fill("Tlemcen");
  await next(page);
}

test("responsibilities and essential skills are required across all locations", async ({
  page,
}) => {
  await positions(page);
  await page.getByRole("button", { name: "Review request" }).click();
  await expect(page.getByText("Describe the responsibilities.")).toBeVisible();
  await expect(
    page.getByText("Enter the skills needed on day one."),
  ).toBeVisible();
  await page.getByLabel("Trainable skills").fill("CRM experience");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("status")).toContainText("3");
  await next(page);
  await expect(page.getByLabel("Trainable skills")).toHaveValue(
    "CRM experience",
  );
});

for (const width of [1366, 375]) {
  test(`preview and revise the Account Manager request at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await positions(page);
    await page
      .getByLabel("Responsibilities")
      .fill("Manage key accounts and renewals in western Algeria.");
    await page
      .getByLabel("Essential skills")
      .fill("Fluency in French and English");
    await page.getByLabel("Trainable skills").fill("CRM experience");
    await page.getByRole("button", { name: "Review request" }).click();
    await expect(
      page.getByText("Nothing has been saved or sent to HR."),
    ).toBeVisible();
    const review = page.getByRole("region", { name: "Request summary" });
    for (const value of [
      "Account Manager",
      "Sales",
      "Two new contracts",
      "April 1, 2027",
      "Oran",
      "2 vacancies",
      "Tlemcen",
      "1 vacancy",
      "3 vacancies",
      "Manage key accounts",
      "Fluency in French and English",
      "CRM experience",
    ]) {
      await expect(review).toContainText(value);
    }
    await expect(
      page.getByRole("button", { name: /submit|save/i }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Edit requirements" }).click();
    await page.getByLabel("Preferred skills").fill("Three years in sales");
    await page.getByRole("button", { name: "Return to review" }).click();
    await expect(review).toContainText("Three years in sales");
    await page.getByRole("button", { name: "Edit vacancies" }).click();
    await page.getByLabel("Vacancies 2").fill("2");
    await page.getByRole("button", { name: "Return to review" }).click();
    await expect(review).toContainText("4 vacancies");
    await page.getByRole("button", { name: "Edit hiring need" }).click();
    await page.getByLabel("Job title").fill("Senior Account Manager");
    await page.getByRole("button", { name: "Return to review" }).click();
    await expect(review).toContainText("Senior Account Manager");
    await expect(review).toContainText("CRM experience");
    await expect(review).toContainText("4 vacancies");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });
}

test("My requests keeps the unfinished preview in the current tab", async ({
  page,
}) => {
  await hiringNeed(page);
  await page.getByLabel("Location 1", { exact: true }).fill("Oran");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "My requests" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: "Resume preview" }).click();
  await expect(page.getByLabel("Location 1", { exact: true })).toHaveValue(
    "Oran",
  );
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("Job title")).toHaveValue("Account Manager");
});
