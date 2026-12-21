import { expect, test } from "@playwright/test";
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
  Buffer.from(`%PDF-1.4\n% synthetic screening test ${id}\n%%EOF\n`);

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
        ids.map((id) => id + ",screening,1").join("\n"),
    );
    const result = spawnSync(
      "cargo",
      [
        ["run", "-q", "--manifest-path", "services/api/Cargo.toml", "--"],
        ["import", "--archive", join(dir, "archive")],
        ["--manifest", join(dir, "manifest.json")],
        ["--mapping", join(dir, "mapping.csv")],
        ["--opening", "screening=" + reference, "--actor", actor],
      ].flat(),
      { encoding: "utf8", env: process.env, timeout: 300000 },
    );
    expect(result.status).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the recruiter screens applications and forwards only the shortlisted one", async ({
  browser,
  page: manager,
}) => {
  test.setTimeout(400000);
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
  const me = await (await call(recruiter, "GET", "me")).json();
  importSynthetic(campaign.reference, me.id, ["CV-9101", "CV-9102", "CV-9103"]);

  await recruiter.goto("/workspace/campaigns/" + campaign.id);
  const row = (source: string) =>
    recruiter.getByRole("row").filter({ hasText: source });
  const decide = async (source: string, outcome: string, reason: string) => {
    await row(source)
      .getByRole("button", { name: "Decide on " + source })
      .click();
    const dialog = recruiter.getByRole("dialog");
    await dialog.getByRole("radio", { name: outcome }).check();
    const record = dialog.getByRole("button", { name: "Record decision" });
    // Shortlisting and rejecting need a reason.
    await expect(record).toBeDisabled();
    await dialog.getByLabel("Reason").fill(reason);
    await record.click();
    await expect(dialog).toBeHidden();
  };
  await decide("CV-9101", "Shortlist", "Clear renewals evidence");
  await expect(row("CV-9101")).toContainText("Shortlisted");
  await expect(row("CV-9101")).toContainText("Screened under V1");
  await decide("CV-9102", "Reject", "No account management");
  await expect(row("CV-9102")).toContainText("Rejected");
  await expect(row("CV-9103")).toContainText("Received");

  // HR reads the decisions but cannot decide.
  await hr.goto("/workspace/campaigns/" + campaign.id);
  await expect(
    hr.getByRole("row").filter({ hasText: "CV-9101" }),
  ).toContainText("Shortlisted");
  await expect(hr.getByRole("button", { name: /^Decide on/ })).toHaveCount(0);
  const rows = (await (
    await call(recruiter, "GET", "campaigns/" + campaign.id + "/applications")
  ).json()) as {
    applications: {
      id: string;
      source_id: string;
      screening_version: number;
    }[];
  };
  const third = rows.applications.find((a) => a.source_id === "CV-9103")!;
  const denied = await call(hr, "POST", `applications/${third.id}/screening`, {
    version: third.screening_version,
    outcome: "shortlisted",
    reason: "Not mine to decide",
  });
  expect(denied.status()).toBe(403);

  for (const source of ["CV-9101", "CV-9102", "CV-9103"])
    await row(source).getByRole("checkbox").check();
  await recruiter
    .getByRole("button", { name: "Forward to evaluation…" })
    .click();
  const dialog = recruiter.getByRole("dialog");
  await expect(dialog).toContainText("Will be forwarded (1)");
  await expect(dialog).toContainText("Skipped (2)");
  await expect(dialog.getByRole("listitem")).toHaveText([
    "CV-9101",
    "CV-9102 · Not shortlisted",
    "CV-9103 · Not shortlisted",
  ]);
  await dialog.getByRole("button", { name: "Forward 1" }).click();
  await expect(dialog).toContainText("1 forwarded");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(row("CV-9101")).toContainText("Forwarded to evaluation");
  await expect(row("CV-9102")).toContainText("Rejected");
  await expect(row("CV-9103")).toContainText("Received");
  await expect(
    row("CV-9101").getByRole("button", { name: /^Decide on/ }),
  ).toHaveCount(0);
});
