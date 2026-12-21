import { expect, test, type Browser, type Page } from "@playwright/test";

test.skip(!!process.env.PREVIEW_ONLY, "Requires sign-in and a database");

const click = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();

async function signIn(page: Page, role: string) {
  await page.goto("/");
  await click(page, role);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}
async function as(browser: Browser, role: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, role);
  return page;
}
async function add(page: Page, label: string, value: string) {
  const input = page.getByLabel(label, { exact: true });
  await input.fill(value);
  await input.press("Enter");
}
/** Demo accounts keep their requests between runs, so each test uses its own title. */
const uniqueTitle = () => "Account Manager " + crypto.randomUUID().slice(0, 8);
const row = (page: Page, title: string) =>
  page.getByRole("listitem").getByRole("button", { name: title });
const saved = (page: Page) =>
  expect(page.getByText("Draft saved", { exact: true })).toBeVisible();

async function hiringNeed(page: Page, title: string) {
  await click(page, "New request");
  await page.getByLabel("Job title").fill(title);
  await page
    .getByLabel("Hiring justification")
    .fill("Two new contracts need dedicated account coverage.");
  await page.getByLabel("Target date").fill("2099-04-01");
  await page.getByLabel("Location 1", { exact: true }).fill("Oran");
  await page.getByLabel("Vacancies 1").fill("2");
  await click(page, "Add location");
  await page.getByLabel("Location 2", { exact: true }).fill("Tlemcen");
}
async function requirements(page: Page) {
  await click(page, "Requirements");
  await add(page, "New responsibility", "Manage accounts and renewals.");
  await add(page, "Essential skills", "French, English");
  await add(page, "Trainable skills", "CRM");
}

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
  // The manager's list agrees after a refresh.
  await page.reload();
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
      role === "HR director" ? 404 : 403,
    );
    await expect(page.getByRole("button", { name: "New request" })).toHaveCount(
      0,
    );
  });
