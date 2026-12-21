import { expect, test, type Page } from "@playwright/test";
import { as, click, row, signIn, uniqueTitle } from "./staffing";
import { submitPreparation } from "./preparation";

test.skip(!!process.env.PREVIEW_ONLY, "Needs authenticated accounts");

const api = "http://127.0.0.1:8080/v1/";
async function call(page: Page, method: string, path: string, data?: unknown) {
  const session = (await page.context().cookies()).find(
    (c) => c.name === "doxa-session",
  )!;
  return page.request.fetch(api + path, {
    method,
    data,
    headers: { Authorization: "Bearer " + session.value },
  });
}

const criterion = (skill: string) => ({
  skill,
  criterion: "Explain a renewal in " + skill,
  method: "Interview",
  anchors: ["None", "Partial", "Clear", "Detailed", "Persuasive"],
});

/** Prepares the posting and rubric through the API and returns the request ID. */
async function preparedLaunch(
  title: string,
  manager: Page,
  hr: Page,
  recruiter: Page,
) {
  const id = crypto.randomUUID();
  const path = "staffing-requests/" + id;
  const steps: [Page, string, string, unknown][] = [
    [
      manager,
      "PUT",
      "",
      {
        version: 0,
        content: {
          jobTitle: title,
          department: "Sales",
          justification: "Two new contracts",
          targetDate: "2099-04-01",
          vacancies: [{ location: "Oran", count: "2" }],
          responsibilities: ["Manage accounts"],
          essential: ["French"],
          preferred: [],
          trainable: [],
          criteria: [],
        },
      },
    ],
    [manager, "POST", "/submit", { version: 1 }],
    [
      hr,
      "POST",
      "/review",
      { revision: 1, action: "approve", message: "Budget confirmed" },
    ],
    [
      recruiter,
      "PUT",
      "/preparation",
      {
        version: 0,
        submit: true,
        posting: {
          title,
          description: "Support customers in western Algeria.",
          responsibilities: ["Manage accounts"],
          essential: ["French"],
          preferred: [],
          terms: "Permanent",
          documents: ["Resume"],
          instructions: "Apply through the Sales department.",
          channels: [
            { channel: "Internal", reason: "Known colleagues" },
            { channel: "Job boards", reason: "Experienced applicants" },
          ],
          notes: "",
        },
      },
    ],
    [
      manager,
      "PUT",
      "/preparation",
      { version: 0, submit: true, rubric: [criterion("French")] },
    ],
  ];
  for (const [page, method, suffix, body] of steps)
    expect((await call(page, method, path + suffix, body)).status()).toBe(200);
  return id;
}

const task = (page: Page, id: string) =>
  page.locator('main a[href*="' + id + '"]');
const status = (page: Page) => page.getByLabel("Launch").getByRole("status");

test("HR returns then approves a version and the recruiter activates it", async ({
  browser,
  page: manager,
}) => {
  test.setTimeout(150000);
  await signIn(manager, "Department manager");
  const hr = await as(browser, "HR director");
  const recruiter = await as(browser, "Recruiter");
  const title = uniqueTitle();
  const id = await preparedLaunch(title, manager, hr, recruiter);
  const launch = "staffing-requests/" + id + "/launch";
  const open = "/workspace?preparation=" + id;

  await recruiter.goto(open);
  await expect(status(recruiter)).toContainText("awaiting HR review");
  await expect(
    recruiter.getByRole("button", { name: "Activate campaign" }),
  ).toHaveCount(0);
  const early = { revision: 1, channels: ["Internal"] };
  expect((await call(recruiter, "POST", launch, early)).status()).toBe(409);
  expect((await call(hr, "POST", launch, early)).status()).toBe(403);

  await hr.goto("/workspace?view=inbox");
  await expect(task(hr, id)).toContainText("Review launch");
  await task(hr, id).click();
  await expect(hr.getByText("Known colleagues")).toBeVisible();
  await expect(hr.getByText("Explain a renewal in French")).toBeVisible();
  await click(hr, "Return for edits");
  await hr.getByLabel("Reason").fill("State the weekly hours.");
  await expect(
    hr.getByRole("button", { name: "Confirm return" }),
  ).toBeDisabled();
  await hr.getByLabel("Posting and sourcing strategy").check();
  await click(hr, "Confirm return");
  await expect(status(hr)).toContainText("HR returned version 1");

  await recruiter.goto("/workspace?view=inbox");
  await expect(task(recruiter, id)).toContainText("Revise posting");
  await task(recruiter, id).click();
  await expect(
    recruiter.getByText("Samira: State the weekly hours."),
  ).toBeVisible();
  await recruiter.getByLabel("Employment terms").fill("Permanent, 40 hours");
  await submitPreparation(recruiter);

  await hr.goto("/workspace?view=inbox");
  await expect(task(hr, id)).toContainText("Version 2");
  await task(hr, id).click();
  const versions = hr.getByRole("region", { name: "Versions", exact: true });
  await expect(versions.getByText("Permanent, 40 hours")).toBeVisible();
  await click(hr, "Approve version 2");
  await hr.getByLabel("Reason").fill("Terms are complete.");
  await click(hr, "Confirm approval");
  await expect(status(hr)).toContainText("Version 2 is approved");

  // The page kept the older version open, so its state must be reloaded first.
  await recruiter.goto("/workspace?view=inbox");
  await expect(task(recruiter, id)).toContainText("Activate campaign");
  await task(recruiter, id).click();
  await click(recruiter, "Activate campaign");
  const dialog = recruiter.getByRole("dialog");
  await expect(dialog).toContainText("does not post anything");
  await expect(dialog.getByRole("checkbox")).toHaveCount(2);
  await expect(
    dialog.getByRole("button", { name: "Confirm activation" }),
  ).toBeDisabled();
  const other = { revision: 2, channels: ["Professional networks"] };
  expect((await call(recruiter, "POST", launch, other)).status()).toBe(422);
  await dialog.getByLabel("Job boards").check();
  await click(recruiter, "Confirm activation");
  await expect(status(recruiter)).toContainText(
    /Campaign [A-Z0-9]+-\d{4}-\d{2}-\d{3}/,
  );
  const again = { revision: 2, channels: ["Internal"] };
  expect((await call(recruiter, "POST", launch, again)).status()).toBe(409);

  // An edit after approval waits for HR while the campaign keeps version 2.
  await manager.goto(open);
  await click(manager, "Revise rubric");
  await manager.getByLabel("Reason").fill("Assess contract writing.");
  await click(manager, "Reopen for edits");
  await click(manager, "Edit criterion 1");
  await manager
    .getByRole("dialog")
    .getByRole("textbox", { name: "Criterion", exact: true })
    .fill("Write a renewal in French");
  await click(manager, "Apply criterion");
  await submitPreparation(manager);
  await expect(status(manager)).toContainText(
    "Version 3 is awaiting HR review",
  );
  await expect(status(manager)).toContainText("Active on version 2");
  await manager.reload();
  await manager.getByText("Version 1 · Returned for edits").click();
  await expect(
    manager
      .getByText("Explain a renewal in French")
      .filter({ visible: true })
      .first(),
  ).toBeVisible();

  await hr.goto("/workspace");
  await expect(row(hr, title)).toContainText("Campaign active");
  await expect(row(hr, title)).toContainText("Ready for HR review");
  await hr.goto(open);
  await hr.getByText("Version 2 · Approved and used").click();
  await expect(hr.getByText("Channels used: Job boards")).toBeVisible();

  // Comparing versions is read-only: the latest is set against version 2.
  const compare = hr.getByRole("region", { name: "Compare versions" });
  await expect(compare.getByLabel("From")).toHaveValue("2");
  await expect(compare.getByLabel("To")).toHaveValue("3");
  await expect(compare.getByRole("group", { name: "Version 2" })).toContainText(
    "Assess contract writing.",
  );
  await expect(compare).toContainText("French · Criterion");
  await expect(compare).toContainText("Write a renewal in French");
  await compare.getByLabel("From").selectOption("1");
  await compare.getByLabel("To").selectOption("2");
  await expect(compare.getByRole("group", { name: "Version 1" })).toContainText(
    "State the weekly hours.",
  );
  await expect(compare).toContainText("Permanent, 40 hours");
  await expect(
    compare.getByRole("region", { name: "Evaluation rubric" }),
  ).toContainText("No changes.");
  await manager.goto(open);
  const own = manager.getByRole("region", { name: "Compare versions" });
  await expect(own).toContainText("Write a renewal in French");
  await expect(own).not.toContainText("Posting and sourcing strategy");
  await expect(own).toContainText("Only HR and each part's author");
  await hr.goto(open);
  await expect(status(hr)).toContainText("Version 3 is awaiting HR review");
  await hr.goto("/workspace/audit?record=" + id);
  await expect(
    hr.getByRole("heading", { name: "Launch package approved" }),
  ).toBeVisible();
  await expect(
    hr.getByRole("heading", { name: "Campaign launched" }),
  ).toBeVisible();
  await hr.context().close();
  await recruiter.context().close();
});
