import { expect, test } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { call, preparedLaunch } from "./launch";
import { as, signIn, uniqueTitle } from "./staffing";

test.skip(!!process.env.PREVIEW_ONLY, "Needs authenticated accounts");

// Synthetic files only. The real archive is never used in tests.
const pdf = (id: string) =>
  Buffer.from(`%PDF-1.4\n% synthetic inquiry test ${id}\n%%EOF\n`);

/** Imports synthetic readable CVs into the campaign. */
function importSynthetic(reference: string, actor: string, ids: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "doxa-e2e-"));
  try {
    mkdirSync(join(dir, "archive"));
    const sources = ids.map((source_id) => {
      writeFileSync(join(dir, "archive", source_id + ".pdf"), pdf(source_id));
      const sha256 = createHash("sha256").update(pdf(source_id)).digest("hex");
      return { source_id, sha256, pages: 1, status: "readable", reason: "ok" };
    });
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({ schema_version: 1, sources }),
    );
    writeFileSync(
      join(dir, "mapping.csv"),
      "source_id,opening,profile_version\n" +
        ids.map((id) => id + ",inquiry-test,1").join("\n"),
    );
    const result = spawnSync(
      "cargo",
      [
        ["run", "-q", "--manifest-path", "services/api/Cargo.toml"],
        ["--", "import", "--archive", join(dir, "archive")],
        ["--manifest", join(dir, "manifest.json")],
        ["--mapping", join(dir, "mapping.csv")],
        ["--opening", "inquiry-test=" + reference, "--actor", actor],
      ].flat(),
      { encoding: "utf8", env: process.env, timeout: 300000 },
    );
    expect(result.status, result.stderr).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the manager answers about one application and cannot open the others", async ({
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
  importSynthetic(campaign.reference, me.id, ["CV-9101", "CV-9102"]);

  await recruiter.goto("/workspace/campaigns/" + campaign.id);
  const row = (source: string) =>
    recruiter.getByRole("region", { name: "Application " + source });
  const open = async (source: string) => {
    await recruiter.getByRole("link", { name: source, exact: true }).click();
    return row(source).locator("iframe").getAttribute("src");
  };
  const unrelated = await open("CV-9102");
  const asked = await open("CV-9101");
  await recruiter
    .getByRole("button", { name: "Ask the manager about CV-9101" })
    .click();
  // An empty question is refused before anything is sent.
  await recruiter.getByRole("button", { name: "Send to manager" }).click();
  await expect(row("CV-9101").getByRole("alert")).toHaveText(
    "Write something first.",
  );
  await recruiter
    .getByLabel("Question about CV-9101")
    .fill("Is the account experience enough for this role?");
  await recruiter.getByRole("button", { name: "Send to manager" }).click();
  await expect(row("CV-9101")).toContainText("Waiting for");
  await expect(
    recruiter.getByRole("button", { name: "Ask the manager about CV-9101" }),
  ).toHaveCount(0);
  // A second question while one is open is refused.
  const application = asked!.split("/")[3];
  const again = await call(
    recruiter,
    "POST",
    `applications/${application}/inquiries`,
    { question: "Any news?" },
  );
  expect(again.status()).toBe(409);

  await manager.goto("/workspace?view=inbox");
  await manager
    .getByRole("link")
    .filter({ hasText: title })
    .filter({ hasText: "Give your opinion" })
    .click();
  await expect(
    manager.getByRole("heading", { name: "Second opinion on CV-9101" }),
  ).toBeVisible();
  await expect(manager.getByText("CV-9102")).toHaveCount(0);
  const opened = await manager.request.get(asked!);
  expect(opened.status()).toBe(200);
  expect(Buffer.compare(await opened.body(), pdf("CV-9101"))).toBe(0);
  // A direct link to an unrelated application returns nothing.
  const denied = await manager.request.get(unrelated!);
  expect(denied.status()).toBe(404);
  expect((await denied.body()).length).toBe(0);

  await manager.getByLabel("Your reply").fill("Yes, invite them to interview.");
  await manager.getByRole("button", { name: "Send reply" }).click();
  await expect(
    manager.getByText("Yes, invite them to interview."),
  ).toBeVisible();
  await expect(manager.getByLabel("Your reply")).toHaveCount(0);
  await expect(manager.getByRole("link", { name: "CV-9101.pdf" })).toHaveCount(
    0,
  );
  expect((await manager.request.get(asked!)).status()).toBe(404);

  await recruiter.reload();
  await expect(row("CV-9101")).toContainText("Yes, invite them to interview.");
  await expect(row("CV-9101")).toContainText(
    "Is the account experience enough for this role?",
  );
  await expect(
    recruiter.getByRole("button", { name: "Ask the manager about CV-9101" }),
  ).toBeVisible();
});
