import { expect, test, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { call, preparedLaunch } from "./launch";
import { as, signIn, uniqueTitle } from "./staffing";

test.skip(!!process.env.PREVIEW_ONLY, "Needs authenticated accounts");

// Synthetic files only.
const pdf = (id: string) =>
  Buffer.from(`%PDF-1.4\n% synthetic interview test ${id}\n%%EOF\n`);

function importSynthetic(reference: string, actor: string, ids: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "doxa-e2e-"));
  try {
    mkdirSync(join(dir, "archive"));
    const sources = ids.map((source_id) => {
      const bytes = pdf(source_id);
      writeFileSync(join(dir, "archive", source_id + ".pdf"), bytes);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      return { source_id, sha256, pages: 1, status: "readable", reason: "ok" };
    });
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({ schema_version: 1, sources }),
    );
    writeFileSync(
      join(dir, "mapping.csv"),
      "source_id,opening,profile_version\n" +
        ids.map((id) => id + ",interviews,1").join("\n"),
    );
    const result = spawnSync(
      "cargo",
      [
        ["run", "-q", "--manifest-path", "services/api/Cargo.toml", "--"],
        ["import", "--archive", join(dir, "archive")],
        ["--manifest", join(dir, "manifest.json")],
        ["--mapping", join(dir, "mapping.csv")],
        ["--opening", "interviews=" + reference, "--actor", actor],
      ].flat(),
      { encoding: "utf8", env: process.env, timeout: 300000 },
    );
    expect(result.status).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A forwarded pair of applications in a new campaign with these essential skills. */
async function forwardedCampaign(
  manager: Page,
  hr: Page,
  recruiter: Page,
  sources: string[],
  skills?: string[],
) {
  const title = uniqueTitle();
  const id = await preparedLaunch(title, manager, hr, recruiter, skills);
  const path = "staffing-requests/" + id + "/launch";
  const approve = { revision: 1, outcome: "approved", reason: "Matches" };
  expect((await call(hr, "POST", path + "/review", approve)).status()).toBe(
    200,
  );
  const used = { revision: 1, channels: ["Internal"] };
  expect((await call(recruiter, "POST", path, used)).status()).toBe(200);
  const campaigns = await (await call(recruiter, "GET", "campaigns")).json();
  const campaign = campaigns.find((c: { title: string }) => c.title === title);
  const me = await (await call(recruiter, "GET", "me")).json();
  importSynthetic(campaign.reference, me.id, sources);
  const { applications } = (await (
    await call(recruiter, "GET", "campaigns/" + campaign.id + "/applications")
  ).json()) as { applications: { id: string }[] };
  for (const a of applications) {
    const decision = { version: 0, outcome: "shortlisted", reason: "Fits" };
    const path = `applications/${a.id}/screening`;
    expect((await call(recruiter, "POST", path, decision)).status()).toBe(200);
  }
  const forward = {
    applications: applications.map((a) => ({ id: a.id, version: 1 })),
  };
  const forwarded = await call(
    recruiter,
    "POST",
    `campaigns/${campaign.id}/forwarding`,
    forward,
  );
  expect(forwarded.status()).toBe(200);
  return { ...campaign, applications } as {
    id: string;
    title: string;
    applications: { id: string }[];
  };
}

test("the coordinator invites one eligible assessor per skill and confirms once", async ({
  browser,
  page: manager,
}) => {
  test.setTimeout(400000);
  await signIn(manager, "Department manager");
  const hr = await as(browser, "HR director");
  const recruiter = await as(browser, "Recruiter");
  const coordinator = await as(browser, "Coordinator");
  const assessor = await as(browser, "Assessor");
  const campaign = await forwardedCampaign(manager, hr, recruiter, [
    "CV-9401",
    "CV-9402",
  ]);
  // Start from an assessor without any declared expertise.
  const none = { skills: [], availability: [] };
  expect((await call(assessor, "PUT", "me/expertise", none)).status()).toBe(
    200,
  );

  const unscheduled = (source: string) =>
    coordinator
      .getByRole("region", { name: "Unscheduled applicants" })
      .getByRole("row")
      .filter({ hasText: campaign.title })
      .filter({ hasText: source });
  await coordinator.goto("/workspace");
  await expect(
    coordinator.getByRole("heading", { name: "Interview schedule" }),
  ).toBeVisible();
  await unscheduled("CV-9401")
    .getByRole("button", { name: "Invite CV-9401 French" })
    .click();
  let dialog = coordinator.getByRole("dialog");
  const mehdi = dialog.getByLabel("Assessor").locator("option", {
    hasText: "Mehdi",
  });
  // Mehdi has not declared French, so he cannot be chosen.
  await expect(mehdi).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // The assessor declares the skill and weekly hours.
  await assessor.goto("/workspace");
  await assessor
    .getByRole("navigation")
    .getByRole("link", { name: "Expertise and availability" })
    .click();
  await assessor.getByLabel("Add a skill").fill("French");
  await assessor.getByRole("button", { name: "Add", exact: true }).click();
  await assessor.getByRole("button", { name: "Add hours" }).click();
  await assessor.getByRole("button", { name: "Save" }).click();
  await expect(assessor.getByText("Saved.", { exact: true })).toBeVisible();
  await expect(
    assessor.getByRole("list", { name: "Your skills" }),
  ).toContainText("French");

  // One group invitation creates a separate interview for each applicant.
  const day = new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10);
  await coordinator.reload();
  for (const source of ["CV-9401", "CV-9402"])
    await unscheduled(source)
      .getByRole("checkbox", { name: `Select ${source} French` })
      .check();
  await coordinator.getByRole("button", { name: "Invite selected…" }).click();
  dialog = coordinator.getByRole("dialog");
  await expect(dialog).toContainText("each of 2 applicants");
  const option = await mehdi.first().getAttribute("value");
  await dialog.getByLabel("Assessor").selectOption(option!);
  await dialog.getByLabel("Meeting link").fill("https://meet.example.test/r1");
  await dialog
    .getByLabel("Preparation details (optional)")
    .fill("Bring one renewal example.");
  await dialog.getByLabel("Slot 1").fill(day + "T10:00");
  await dialog.getByRole("button", { name: "Propose 2 interviews" }).click();
  await expect(dialog).toBeHidden();
  await expect(unscheduled("CV-9401")).toHaveCount(0);

  const pending = coordinator
    .getByRole("region", { name: "Pending confirmation" })
    .getByRole("row")
    .filter({ hasText: campaign.title });
  await expect(pending).toHaveCount(2);
  // Nothing is sent yet: the assessor sees neither interview.
  await assessor.goto("/workspace");
  await expect(
    assessor.getByRole("heading", { name: "My assignments" }),
  ).toBeVisible();
  await expect(assessor.getByText(campaign.title)).toHaveCount(0);

  for (const source of ["CV-9401", "CV-9402"])
    await pending
      .filter({ hasText: source })
      .getByRole("checkbox", { name: `Select ${source} French` })
      .check();
  await coordinator
    .getByRole("button", { name: "Confirm invitations…" })
    .click();
  dialog = coordinator.getByRole("dialog");
  await expect(dialog).toContainText("Send 2 invitations?");
  await dialog.getByRole("button", { name: "Send 2" }).click();
  await expect(dialog).toBeHidden();
  await expect(pending).toHaveCount(0);
  await coordinator.goto("/workspace?week=" + day);
  await expect(
    coordinator
      .getByRole("region", { name: "Confirmed this week" })
      .getByRole("row")
      .filter({ hasText: campaign.title }),
  ).toHaveCount(2);

  // Each invitation is confirmed once, and only by a coordinator.
  const schedule = await (
    await call(coordinator, "GET", `interviews/schedule?week=${day}`)
  ).json();
  const ids = schedule.confirmed
    .filter((i: { campaign: { id: string } }) => i.campaign.id === campaign.id)
    .map((i: { id: string }) => i.id);
  expect(ids).toHaveLength(2);
  const again = await call(coordinator, "POST", "interviews/confirmation", {
    interviews: ids,
  });
  expect(again.status()).toBe(409);
  const denied = await call(assessor, "POST", "interviews/confirmation", {
    interviews: ids,
  });
  expect(denied.status()).toBe(403);

  // The assessor now sees both interviews and opens the assigned file.
  await assessor.reload();
  const cards = assessor
    .getByRole("article")
    .filter({ hasText: campaign.title });
  await expect(cards).toHaveCount(2);
  const card = cards.filter({ hasText: "CV-9401" });
  await expect(card).toContainText("https://meet.example.test/r1");
  await expect(card).toContainText("Bring one renewal example.");
  const link = card.getByRole("link", { name: "CV-9401.pdf" });
  const href = await link.getAttribute("href");
  expect((await assessor.request.get(href!)).status()).toBe(200);
});

test("a campaign plan books four sessions only once the coordinator confirms it", async ({
  browser,
  page: manager,
}) => {
  test.setTimeout(400000);
  await signIn(manager, "Department manager");
  const hr = await as(browser, "HR director");
  const recruiter = await as(browser, "Recruiter");
  const coordinator = await as(browser, "Coordinator");
  const assessor = await as(browser, "Assessor");
  // Skills of its own, so interviews left by other tests need no planning here.
  const suffix = crypto.randomUUID().slice(0, 6);
  const skills = ["Pricing " + suffix, "Reporting " + suffix];
  const campaign = await forwardedCampaign(
    manager,
    hr,
    recruiter,
    ["CV-9411", "CV-9412"],
    skills,
  );
  // One assessor has exactly the time for four consecutive hours.
  const date = new Date(Date.now() + 15 * 86400000);
  const day = date.toISOString().slice(0, 10);
  const weekday = date.getUTCDay() || 7;
  const expertise = {
    skills,
    availability: [{ weekday, starts: "09:00", ends: "13:00" }],
  };
  expect(
    (await call(assessor, "PUT", "me/expertise", expertise)).status(),
  ).toBe(200);
  const records = async () => {
    const path = `interviews/schedule?campaign=${campaign.id}&week=${day}`;
    return (await (await call(coordinator, "GET", path)).json()).counts;
  };
  const waiting = { unscheduled: 4, pending: 0, confirmed: 0, outstanding: 0 };

  await coordinator.goto("/workspace");
  const plan = coordinator.getByRole("region", { name: "Plan interviews" });
  await plan.getByLabel("Campaign").selectOption(campaign.id);
  await plan.getByLabel("Minutes per interview").fill("60");
  await plan.getByLabel("From").fill(day);
  await plan.getByLabel("To", { exact: true }).fill(day);
  await plan.getByRole("button", { name: "Preview plan" }).click();
  const sessions = plan
    .getByRole("table", { name: "Proposed sessions" })
    .getByRole("row");
  await expect(sessions).toHaveCount(5);
  for (const hours of ["09:00–10:00", "10:00–11:00", "11:00–12:00"])
    await expect(sessions.filter({ hasText: hours })).toHaveCount(1);
  await expect(sessions.nth(1)).toContainText("4 in this plan");
  expect(await records()).toEqual(waiting);

  // A time that another session of the plan uses is refused, with the reason.
  await sessions
    .nth(1)
    .getByRole("button", { name: /^Change/ })
    .click();
  const dialog = coordinator.getByRole("dialog");
  await dialog.getByLabel("Start, Algiers time").fill(day + "T11:30");
  await dialog.getByRole("button", { name: "Apply change" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Another session in this plan needs Mehdi",
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await plan.screenshot({ path: test.info().outputPath("plan.png") });

  // The assessor becomes unavailable, so confirming books nothing.
  await plan
    .getByLabel("Meeting link for Mehdi")
    .fill("https://meet.example.test/plan");
  const shorter = {
    skills,
    availability: [{ weekday, starts: "09:00", ends: "12:00" }],
  };
  await call(assessor, "PUT", "me/expertise", shorter);
  await plan.getByRole("button", { name: "Confirm 4 interviews" }).click();
  await expect(plan.getByRole("alert")).toContainText(
    "Nothing was booked or sent.",
  );
  expect(await records()).toEqual(waiting);
  await plan.getByRole("button", { name: "Refresh plan" }).click();
  await expect(sessions).toHaveCount(4);
  await expect(
    plan.getByRole("table", { name: "Sessions that are not possible" }),
  ).toContainText("used by other sessions in this plan (Mehdi)");
  await coordinator.setViewportSize({ width: 390, height: 900 });
  await plan.screenshot({ path: test.info().outputPath("plan-phone.png") });
  await coordinator.setViewportSize({ width: 1440, height: 900 });

  // With the hours restored, the four sessions are booked together.
  await call(assessor, "PUT", "me/expertise", expertise);
  await plan.getByRole("button", { name: "Preview plan" }).click();
  await expect(sessions).toHaveCount(5);
  await plan
    .getByLabel("Meeting link for Mehdi")
    .fill("https://meet.example.test/plan");
  await plan.getByRole("button", { name: "Confirm 4 interviews" }).click();
  await expect(coordinator.getByText("4 interviews confirmed.")).toBeVisible();
  expect(await records()).toEqual({ ...waiting, unscheduled: 0, confirmed: 4 });
  await assessor.goto("/workspace");
  await expect(
    assessor.getByRole("article").filter({ hasText: campaign.title }),
  ).toHaveCount(4);
  const input = { duration_minutes: 60, starts_on: day, ends_on: day };
  const path = `campaigns/${campaign.id}/interviews/plan`;
  expect((await call(assessor, "POST", path, input)).status()).toBe(403);
});
