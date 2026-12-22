import { expect, test, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { call, criterion, preparedLaunch } from "./launch";
import { as, signIn, uniqueTitle } from "./staffing";

test.skip(!!process.env.PREVIEW_ONLY, "Needs authenticated accounts");

// Synthetic files only.
const pdf = (id: string) =>
  Buffer.from(`%PDF-1.4\n% synthetic interview test ${id}\n%%EOF\n`);

function importSynthetic(
  reference: string,
  actor: string,
  ids: string[],
  candidate = "",
) {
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
      "source_id,opening,profile_version,candidate_id\n" +
        ids.map((id) => `${id},interviews,1,${candidate}`).join("\n"),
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

/** Forwarded applications in a new campaign, with French as its only skill by default. */
async function forwardedCampaign(
  manager: Page,
  hr: Page,
  recruiter: Page,
  sources: string[],
  {
    skills,
    candidate,
    rubric,
  }: {
    skills?: string[];
    candidate?: string;
    rubric?: ReturnType<typeof criterion>[];
  } = {},
) {
  const title = uniqueTitle();
  const id = await preparedLaunch(
    title,
    manager,
    hr,
    recruiter,
    skills,
    rubric,
  );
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
  importSynthetic(campaign.reference, me.id, sources, candidate);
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

/** The date, at least a week ahead, of this weekday (0 for Sunday). */
function nextDay(weekday: number) {
  const day = new Date(Date.now() + 7 * 86400000);
  day.setUTCDate(day.getUTCDate() + ((weekday - day.getUTCDay() + 7) % 7));
  return day.toISOString().slice(0, 10);
}

test("a candidate confirms a time on a phone, then moves it to Thursday morning", async ({
  browser,
  page: manager,
}) => {
  test.setTimeout(400000);
  await signIn(manager, "Department manager");
  const hr = await as(browser, "HR director");
  const recruiter = await as(browser, "Recruiter");
  const coordinator = await as(browser, "Coordinator");
  const assessor = await as(browser, "Assessor");
  const sarah = await as(browser, "Candidate");
  const [first, thursday] = [nextDay(2), nextDay(4)];
  const { id: candidate } = await (await call(sarah, "GET", "me")).json();
  const campaign = await forwardedCampaign(
    manager,
    hr,
    recruiter,
    ["CV-9411"],
    { skills: ["French", "English"], candidate },
  );
  const expertise = { skills: ["French", "English"], availability: [] };
  expect(
    (await call(assessor, "PUT", "me/expertise", expertise)).status(),
  ).toBe(200);
  const { id: mehdi } = await (await call(assessor, "GET", "me")).json();
  const invite = async (skill: string, slots: string[]) => {
    const path = `campaigns/${campaign.id}/interviews`;
    const proposed = await call(coordinator, "POST", path, {
      applications: campaign.applications.map((a) => a.id),
      skill,
      assessor: mehdi,
      duration_minutes: 45,
      format: "video",
      location: "https://meet.example.test/" + skill.toLowerCase(),
      preparation: "Bring one renewal example.",
      slots: slots.map((slot) => slot + ":00+01:00"),
    });
    expect(proposed.status()).toBe(200);
    const [{ id }] = await proposed.json();
    const confirmation = { interviews: [id] };
    const sent = await call(
      coordinator,
      "POST",
      "interviews/confirmation",
      confirmation,
    );
    expect(sent.status()).toBe(200);
    return id as string;
  };
  const french = await invite("French", [first + "T10:00", first + "T14:00"]);
  await invite("English", [thursday + "T14:00"]);

  // On a phone, each skill has its own details and its own times.
  await sarah.setViewportSize({ width: 390, height: 844 });
  await sarah.goto("/workspace");
  const card = sarah.getByRole("article", { name: campaign.title });
  const interview = (skill: string) =>
    card.getByRole("listitem", { name: skill + " interview" });
  await expect(interview("French")).toContainText("Video · 45 minutes");
  await expect(interview("French")).toContainText("Bring one renewal example.");
  await expect(
    interview("French").getByRole("link", {
      name: "https://meet.example.test/french",
    }),
  ).toBeVisible();
  await interview("French")
    .getByRole("radio", { name: /10:00–10:45/ })
    .check();
  await interview("French")
    .getByRole("button", { name: "Confirm time" })
    .click();
  await expect(interview("French").getByRole("status")).toHaveText(
    "Time confirmed.",
  );
  await expect(interview("French")).toContainText(/Tue .*10:00–10:45/);
  await expect(interview("French").getByRole("radio")).toHaveCount(0);
  await interview("English")
    .getByRole("button", { name: "Confirm time" })
    .click();
  await expect(interview("English")).toContainText(/Thu .*14:00–14:45/);
  const wide = await sarah.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(wide).toBe(false);

  await interview("French")
    .getByRole("button", { name: /^Ask for another time/ })
    .click();
  await sarah.getByLabel("When are you free?").fill("Thursday morning, please");
  await interview("French")
    .getByRole("button", { name: "Send request" })
    .click();
  await expect(interview("French")).toContainText("Thursday morning, please");
  await sarah.reload();
  await expect(interview("French")).toContainText(
    "Waiting for the coordinator",
  );
  await expect(interview("French")).toContainText(/Tue .*10:00–10:45/);

  // The coordinator answers the request. A time that is already booked is refused.
  await coordinator.goto("/workspace");
  const request = coordinator
    .getByRole("region", { name: "Requests for another time" })
    .getByRole("row")
    .filter({ hasText: campaign.title });
  await expect(request).toContainText("Thursday morning, please");
  await request.getByRole("button", { name: "Offer times" }).click();
  const dialog = coordinator.getByRole("dialog");
  await dialog.getByLabel("Slot 1").fill(thursday + "T14:15");
  await dialog.getByRole("button", { name: "Send offer" }).click();
  await expect(dialog.getByRole("alert")).toContainText("busy");
  await dialog.getByLabel("Slot 1").fill(thursday + "T10:00");
  await dialog.getByRole("button", { name: "Send offer" }).click();
  await expect(dialog).toBeHidden();
  await expect(request).toHaveCount(0);

  await sarah.reload();
  await expect(interview("French")).toContainText("New times offered");
  await expect(interview("French")).toContainText(/Tue .*10:00–10:45/);
  await interview("French")
    .getByRole("button", { name: "Confirm time" })
    .click();
  await expect(interview("French").getByRole("status")).toHaveText(
    "Time confirmed.",
  );
  const moved = /Thu .*10:00–10:45/;
  await expect(interview("French")).toContainText(moved);
  await expect(interview("French")).not.toContainText("Tue");
  await expect(interview("English")).toContainText(/Thu .*14:00–14:45/);

  // The coordinator and the assessor see the same current time.
  await coordinator.goto("/workspace?week=" + thursday);
  const row = coordinator
    .getByRole("region", { name: "Confirmed this week" })
    .getByRole("row")
    .filter({ hasText: campaign.title })
    .filter({ hasText: "French" });
  await expect(row.getByText(moved)).toBeVisible();
  await expect(row).toContainText(/Replaced: Tue/);
  await assessor.goto("/workspace");
  const assignment = assessor
    .getByRole("article", { name: /French interview/ })
    .filter({ hasText: campaign.title });
  await expect(assignment.getByText(moved)).toBeVisible();

  // Only the coordinator offers times, and only the candidate confirms one.
  const slots = [thursday + "T11:00:00+01:00"];
  const path = `interviews/${french}/`;
  for (const [page, action, body] of [
    [assessor, "offers", { slots }],
    [sarah, "offers", { slots }],
    [coordinator, "appointment", { starts_at: slots[0] }],
  ] as const)
    expect((await call(page, "POST", path + action, body)).status()).toBe(403);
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
    ["CV-9421", "CV-9422"],
    { skills },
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
  const waiting = {
    unscheduled: 4,
    pending: 0,
    requests: 0,
    confirmed: 0,
    outstanding: 0,
  };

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

test("an assessor evaluates an applicant without an account, and submitting ends their access", async ({
  browser,
  page: manager,
}) => {
  test.setTimeout(400000);
  await signIn(manager, "Department manager");
  const hr = await as(browser, "HR director");
  const recruiter = await as(browser, "Recruiter");
  const coordinator = await as(browser, "Coordinator");
  const assessor = await as(browser, "Assessor");
  const criteria = ["Explain a renewal", "Write a summary", "Take a call"];
  const campaign = await forwardedCampaign(
    manager,
    hr,
    recruiter,
    ["CV-9431"],
    { rubric: criteria.map((text) => criterion("French", text)) },
  );
  const application = campaign.applications[0].id;
  const expertise = { skills: ["French"], availability: [] };
  expect(
    (await call(assessor, "PUT", "me/expertise", expertise)).status(),
  ).toBe(200);
  const { id: mehdi } = await (await call(assessor, "GET", "me")).json();
  const starts = new Date(Date.now() + 90000);
  const proposed = await call(
    coordinator,
    "POST",
    `campaigns/${campaign.id}/interviews`,
    {
      applications: [application],
      skill: "French",
      assessor: mehdi,
      duration_minutes: 15,
      format: "in_person",
      location: "Oran office",
      preparation: "",
      slots: [starts.toISOString()],
    },
  );
  expect(proposed.status()).toBe(200);
  const [{ id }] = await proposed.json();
  const confirmation = { interviews: [id] };
  expect(
    (
      await call(coordinator, "POST", "interviews/confirmation", confirmation)
    ).status(),
  ).toBe(200);

  // The applicant has no account, so the coordinator records the agreed time.
  const week = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
  }).format(starts);
  await coordinator.goto("/workspace?week=" + week);
  const row = coordinator
    .getByRole("region", { name: "Confirmed this week" })
    .getByRole("row")
    .filter({ hasText: campaign.title });
  await row.getByRole("button", { name: /^Record time/ }).click();
  await coordinator
    .getByRole("dialog")
    .getByRole("button", { name: "Record time" })
    .click();
  await expect(coordinator.getByRole("dialog")).toBeHidden();
  await expect(row.getByRole("button", { name: /^Record time/ })).toHaveCount(
    0,
  );

  await assessor.goto("/workspace");
  const card = assessor
    .getByRole("region", { name: /^Pending evaluations/ })
    .getByRole("article")
    .filter({ hasText: campaign.title });
  const file = await card
    .getByRole("link", { name: "CV-9431.pdf" })
    .getAttribute("href");
  expect((await assessor.request.get(file!)).status()).toBe(200);
  await card.getByRole("link", { name: "Start evaluation" }).click();
  const section = (name: string) => assessor.getByRole("region", { name });
  const summary = assessor.getByRole("region", {
    name: "Summary",
    exact: true,
  });
  await assessor.getByRole("radio", { name: "Interview" }).check();
  await section(criteria[0]).getByRole("radio", { name: "4 Detailed" }).check();
  await section(criteria[0])
    .getByLabel("Observations")
    .fill("Explained the notice period.");
  await section(criteria[1])
    .getByRole("radio", { name: "5 Persuasive" })
    .check();
  await section(criteria[1])
    .getByLabel("Observations")
    .fill("Clear one-page summary.");

  // An unanswered criterion is missing, not N/A, and blocks the submission.
  await summary.getByRole("button", { name: "Submit evaluation" }).click();
  await expect(summary.getByRole("alert")).toContainText("missing answers");
  await expect(
    summary.getByRole("list", { name: "Missing answers" }),
  ).toContainText("Rating · " + criteria[2]);
  await section(criteria[2]).getByRole("radio", { name: /^N\/A/ }).check();
  await section(criteria[2])
    .getByLabel("Observations")
    .fill("The role has no phone contact.");
  await expect(summary).toContainText("Draft saved");
  await expect(summary).toContainText(
    "Average 4.5 of 5 over 2 rated criteria, 1 N/A",
  );

  // The draft survives a reload and stays private. The interview has not started.
  await assessor.reload();
  await expect(section(criteria[0]).getByLabel("Observations")).toHaveValue(
    "Explained the notice period.",
  );
  const reports = `applications/${application}/evaluations`;
  expect(await (await call(hr, "GET", reports)).json()).toEqual([]);
  await summary.getByRole("button", { name: "Submit evaluation" }).click();
  await expect(summary.getByRole("alert")).toContainText("has started");
  await assessor.waitForTimeout(
    Math.max(0, starts.getTime() - Date.now()) + 1000,
  );
  await summary.getByRole("button", { name: "Submit evaluation" }).click();
  const dialog = assessor.getByRole("dialog", {
    name: "Submit this evaluation?",
  });
  await dialog.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(assessor.getByText(/submitted \d/)).toBeVisible();
  await expect(assessor.getByRole("radio")).toHaveCount(0);

  // The report is final and the CV is closed to its assessor.
  expect((await assessor.request.get(file!)).status()).toBe(404);
  const late = { version: 1, kind: null, exercise_result: "", answers: [] };
  expect(
    (await call(assessor, "PUT", `interviews/${id}/evaluation`, late)).status(),
  ).toBe(409);
  expect((await call(assessor, "GET", reports)).status()).toBe(403);
  await assessor.goto("/workspace");
  await expect(
    assessor
      .getByRole("region", { name: "Past assignments" })
      .getByRole("listitem")
      .filter({ hasText: campaign.title }),
  ).toContainText("Submitted");

  // The recruiter reaches the report from the application.
  await recruiter.goto(
    `/workspace/campaigns/${campaign.id}?view=split&open=${application}`,
  );
  const evaluations = recruiter.getByRole("region", { name: "Evaluations" });
  await expect(evaluations).toContainText("4.5 of 5");
  await evaluations.getByRole("link").click();
  const report = recruiter.getByRole("region", { name: "French" });
  await expect(report).toContainText("4 of 5 · Detailed");
  await expect(report).toContainText("The role has no phone contact.");
});
