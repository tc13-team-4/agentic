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

/** A forwarded pair of applications in a new campaign with French as its skill. */
async function forwardedCampaign(
  manager: Page,
  hr: Page,
  recruiter: Page,
  sources: string[],
) {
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
