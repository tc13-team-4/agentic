import { expect, test, type Page } from "@playwright/test";
import { call, preparedLaunch } from "./launch";
import { as, signIn, uniqueTitle } from "./staffing";

test.skip(!!process.env.PREVIEW_ONLY, "Needs authenticated accounts");

const section = (page: Page) =>
  page.getByRole("region", { name: "Close without finalists" });

/** Opens the closure page from the user's inbox. */
async function fromInbox(page: Page, title: string, action: string) {
  await page.goto("/workspace?view=inbox");
  await page
    .getByRole("link")
    .filter({ hasText: title })
    .filter({ hasText: action })
    .click();
  await expect(section(page)).toBeVisible();
}

test("HR and the manager close an empty campaign by approving the same no-hire", async ({
  browser,
  page: manager,
}) => {
  test.setTimeout(240000);
  await signIn(manager, "Department manager");
  const hr = await as(browser, "HR director");
  const recruiter = await as(browser, "Recruiter");
  const title = uniqueTitle();
  const id = await preparedLaunch(title, manager, hr, recruiter);
  const path = "staffing-requests/" + id + "/launch";
  const approve = { revision: 1, outcome: "approved", reason: "Matches" };
  expect((await call(hr, "POST", path + "/review", approve)).status()).toBe(
    200,
  );
  const used = { revision: 1, channels: ["Internal"] };
  expect((await call(recruiter, "POST", path, used)).status()).toBe(200);
  const campaigns = await (await call(recruiter, "GET", "campaigns")).json();
  const campaign = campaigns.find((c: { title: string }) => c.title === title);
  const closure = `/workspace/campaigns/${campaign.id}/closure`;

  // The manager proposes. An empty reason is refused before anything is sent.
  await manager.goto(closure);
  await expect(section(manager).getByRole("status")).toHaveText(
    "Open · Can close without finalists",
  );
  await section(manager)
    .getByRole("button", { name: "Propose no-hire" })
    .click();
  await section(manager)
    .getByRole("button", { name: "Propose no-hire" })
    .click();
  await expect(section(manager).getByRole("alert")).toHaveText(
    "Write a reason first.",
  );
  await manager
    .getByLabel("Reason for not hiring")
    .fill("No applications arrived.");
  await section(manager)
    .getByRole("button", { name: "Propose no-hire" })
    .click();
  const v1 = manager.getByRole("article", { name: "No-hire proposal V1" });
  await expect(v1).toContainText("No applications arrived.");
  await manager.getByRole("button", { name: "Approve V1" }).click();
  await expect(v1).toContainText("Manager: Approved by");

  // HR cannot close before approving, and a changed proposal voids V1.
  const early = await call(hr, "POST", `campaigns/${campaign.id}/closure`, {
    version: 1,
  });
  expect(early.status()).toBe(409);
  await fromInbox(hr, title, "Approve no-hire");
  await hr.getByRole("button", { name: "Change proposal" }).click();
  await hr
    .getByLabel("Reason for not hiring")
    .fill("No applications in eight weeks.");
  await section(hr).getByRole("button", { name: "Propose no-hire" }).click();
  const v2 = hr.getByRole("article", { name: "No-hire proposal V2" });
  await expect(v2).toContainText("Manager: Not approved yet");
  await hr.getByRole("button", { name: "Approve V2" }).click();
  await expect(v2).toContainText("HR: Approved by");
  await expect(hr.getByRole("button", { name: "Record closure" })).toHaveCount(
    0,
  );

  await fromInbox(manager, title, "Approve no-hire");
  await manager.getByRole("button", { name: "Approve V2" }).click();
  await expect(
    manager.getByRole("article", { name: "No-hire proposal V2" }),
  ).toContainText("Manager: Approved by");
  await expect(
    manager.getByRole("button", { name: "Record closure" }),
  ).toHaveCount(0);

  // The recruiter still sees it open, then HR records the closure.
  await recruiter.goto("/workspace/campaigns");
  const listed = recruiter.getByRole("listitem").filter({ hasText: title });
  await expect(listed).not.toContainText("Closed");
  await fromInbox(hr, title, "Record closure");
  await hr.getByRole("button", { name: "Record closure" }).click();
  await expect(section(hr).getByRole("status")).toHaveText(
    "Closed without a hire · 2 unfilled",
  );
  await expect(section(hr).getByRole("button")).toHaveCount(0);

  await recruiter.reload();
  await expect(listed).toContainText("Closed");
  await recruiter.goto(closure);
  await expect(section(recruiter).getByRole("status")).toHaveText(
    "Closed without a hire · 2 unfilled",
  );
  await expect(recruiter.getByText("eight weeks")).toHaveCount(0);
  await manager.goto(closure);
  await expect(section(manager)).toContainText("closed it under proposal V2");
  await manager.goto("/workspace?view=inbox");
  await expect(
    manager.getByRole("link").filter({ hasText: title }),
  ).toHaveCount(0);
});
