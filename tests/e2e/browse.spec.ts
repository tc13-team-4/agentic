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
  Buffer.from(`%PDF-1.4\n% synthetic browse test ${id}\n%%EOF\n`);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** Imports 27 synthetic applications: CV-9103 has no file, CV-9105 no text. */
function importSynthetic(reference: string, actor: string) {
  const dir = mkdtempSync(join(tmpdir(), "doxa-browse-"));
  try {
    mkdirSync(join(dir, "archive"));
    const sources = Array.from({ length: 27 }, (_, i) => {
      const id = "CV-" + (9101 + i);
      const bytes = pdf(id);
      if (id !== "CV-9103")
        writeFileSync(join(dir, "archive", id + ".pdf"), bytes);
      const blank = id === "CV-9105";
      return {
        source_id: id,
        sha256: sha(bytes),
        pages: 1,
        status: blank ? "no_text" : "readable",
        reason: blank ? "no_extractable_text" : "ok",
      };
    });
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({ schema_version: 1, sources }),
    );
    writeFileSync(
      join(dir, "mapping.csv"),
      "source_id,opening,profile_version\n" +
        sources.map((s) => s.source_id + ",browse,1").join("\n"),
    );
    const args = [
      ["--archive", join(dir, "archive")],
      ["--manifest", join(dir, "manifest.json")],
      ["--mapping", join(dir, "mapping.csv")],
      ["--opening", "browse=" + reference],
      ["--actor", actor],
    ].flat();
    const result = spawnSync(
      "cargo",
      [
        "run",
        "-q",
        "--manifest-path",
        "services/api/Cargo.toml",
        "--",
        "import",
        ...args,
      ],
      { encoding: "utf8", env: process.env, timeout: 300000 },
    );
    expect(JSON.parse(result.stdout).counts).toMatchObject({ created: 27 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a recruiter searches, filters and steps through one campaign", async ({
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
  const page = "/workspace/campaigns/" + campaign.id;

  // A campaign without applications says so.
  await recruiter.goto(page);
  await expect(
    recruiter.getByRole("heading", { name: "No applications yet" }),
  ).toBeVisible();

  const me = await (await call(recruiter, "GET", "me")).json();
  importSynthetic(campaign.reference, me.id);
  await recruiter.reload();
  const rows = recruiter.locator("tbody tr");
  await expect(recruiter.getByText("Page 1 of 2 · 27 matching")).toBeVisible();
  await expect(rows).toHaveCount(25);
  await recruiter.getByRole("link", { name: "Next page" }).click();
  await expect(rows).toHaveCount(2);
  await expect(recruiter).toHaveURL(/page=2/);

  // Search, filters and sort run on the server and stay in the URL.
  const filters = recruiter.getByRole("form", { name: "Filter applications" });
  await filters.getByLabel("Search").fill("cv-911");
  await filters.getByRole("button", { name: "Apply" }).click();
  await expect(rows).toHaveCount(10);
  await filters.getByLabel("Search").fill("");
  await filters.getByLabel("Documents").selectOption("true");
  await filters.getByRole("button", { name: "Apply" }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("File missing");
  await expect(rows.nth(1)).toContainText("No extractable text");
  await filters.getByLabel("Documents").selectOption("");
  await filters.getByLabel("Stage").selectOption("received");
  await filters.getByLabel("Sort by").selectOption("source");
  await filters.getByLabel("Order").selectOption("desc");
  await filters.getByRole("button", { name: "Apply" }).click();
  await expect(rows.first()).toContainText("CV-9127");
  await recruiter.reload();
  await expect(rows.first()).toContainText("CV-9127");
  await filters.getByLabel("Search").fill("CV-0000");
  await filters.getByRole("button", { name: "Apply" }).click();
  await expect(
    recruiter.getByRole("heading", { name: "No matching applications" }),
  ).toBeVisible();

  // Next and previous keep the place across pages and a refresh.
  await recruiter.goto(page);
  await recruiter.getByRole("link", { name: "CV-9125", exact: true }).click();
  const panel = recruiter.getByRole("region", { name: "Application CV-9125" });
  await expect(panel.getByText("25 of 27")).toBeVisible();
  const frame = panel.locator("iframe");
  const src = await frame.getAttribute("src");
  expect(src).toMatch(/^\/workspace\/documents\//);
  await panel.getByRole("link", { name: "Next" }).click();
  const after = recruiter.getByRole("region", { name: "Application CV-9126" });
  await expect(after.getByText("26 of 27")).toBeVisible();
  await expect(recruiter).toHaveURL(/page=2/);
  await expect(
    recruiter.locator("tbody tr[aria-current]").filter({ hasText: "CV-9126" }),
  ).toHaveCount(1);
  await recruiter.reload();
  await expect(after.getByText("26 of 27")).toBeVisible();
  await after.getByRole("link", { name: "Previous" }).click();
  await expect(panel.getByText("25 of 27")).toBeVisible();

  // The stored file is served, an incomplete one shows its state instead.
  const opened = await recruiter.request.get(src!);
  expect(opened.status()).toBe(200);
  expect(Buffer.compare(await opened.body(), pdf("CV-9125"))).toBe(0);
  await recruiter.getByRole("link", { name: "CV-9103", exact: true }).click();
  const missing = recruiter.getByRole("region", {
    name: "Application CV-9103",
  });
  await expect(
    missing.getByRole("heading", { name: "File missing" }),
  ).toBeVisible();
  await expect(missing.locator("iframe")).toHaveCount(0);
  await expect(missing.getByText("Incomplete")).toBeVisible();

  // A denied link gets no content, an unknown application opens nothing.
  // A manager with no open question about it learns nothing, not even that it exists.
  const denied = await manager.request.get(src!);
  expect(denied.status()).toBe(404);
  expect((await denied.body()).length).toBe(0);
  await recruiter.goto(page + "?open=" + crypto.randomUUID());
  await expect(
    recruiter.getByRole("heading", { name: "Application not available" }),
  ).toBeVisible();
  await manager.goto(page + "?open=" + src!.split("/")[3]);
  await expect(
    manager.getByRole("heading", { name: "No access to applications" }),
  ).toBeVisible();
  await expect(manager.getByText("CV-9125")).toHaveCount(0);
});
