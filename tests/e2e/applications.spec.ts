import { expect, test, type Page } from "@playwright/test";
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
  Buffer.from(`%PDF-1.4\n% synthetic browser test ${id}\n%%EOF\n`);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** Runs the import command and returns its exit code and counts. */
function runImport(args: string[]) {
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
  expect(result.stderr).not.toContain("Nothing was imported");
  return {
    code: result.status,
    counts: JSON.parse(result.stdout).counts as Record<string, number>,
  };
}

const documentLink = (page: Page, name: string) =>
  page.getByRole("link", { name, exact: true });

test("the recruiter opens imported applications and their private files", async ({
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

  const dir = mkdtempSync(join(tmpdir(), "doxa-e2e-"));
  try {
    mkdirSync(join(dir, "archive"));
    const files = { "CV-9001": pdf("CV-9001"), "CV-9002": pdf("CV-9002") };
    for (const [name, bytes] of Object.entries(files))
      writeFileSync(join(dir, "archive", name + ".pdf"), bytes);
    const sources = [
      ["CV-9001", sha(files["CV-9001"]), "readable", "ok"],
      ["CV-9002", sha(files["CV-9002"]), "no_text", "no_extractable_text"],
      ["CV-9003", sha(pdf("CV-9003")), "readable", "ok"],
    ].map(([source_id, sha256, status, reason]) => ({
      source_id,
      sha256,
      pages: 1,
      status,
      reason,
    }));
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({ schema_version: 1, sources }),
    );
    writeFileSync(
      join(dir, "mapping.csv"),
      "source_id,opening,profile_version\n" +
        sources.map((s) => s.source_id + ",browser-test,1").join("\n"),
    );
    const args = [
      ["--archive", join(dir, "archive")],
      ["--manifest", join(dir, "manifest.json")],
      ["--mapping", join(dir, "mapping.csv")],
      ["--opening", "browser-test=" + campaign.reference],
      ["--actor", me.id],
    ].flat();
    const first = runImport(args);
    expect(first.code).toBe(1);
    expect(first.counts).toMatchObject({
      created: 3,
      incomplete: 2,
      missing_files: 1,
    });
    const second = runImport(args);
    expect(second.counts).toMatchObject({ created: 0, unchanged: 2 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  await recruiter.goto("/workspace");
  await recruiter.getByRole("link", { name: "Applications" }).click();
  await recruiter.getByRole("link", { name: title }).click();
  await expect(
    recruiter.getByText("3 applications · 2 incomplete"),
  ).toBeVisible();
  const rows = recruiter.getByRole("row");
  await expect(rows).toHaveCount(4);
  const row = (source: string) => rows.filter({ hasText: source });
  await expect(row("CV-9001")).toContainText("V1");
  await expect(row("CV-9001")).not.toContainText("Incomplete");
  await expect(row("CV-9002")).toContainText("No extractable text");
  await expect(row("CV-9002")).toContainText("Incomplete");
  await expect(row("CV-9003")).toContainText("File missing");
  await expect(documentLink(recruiter, "CV-9003.pdf")).toHaveCount(0);

  await recruiter.getByRole("link", { name: "CV-9001", exact: true }).click();
  const href = await recruiter
    .getByRole("link", { name: "Open in a new tab" })
    .getAttribute("href");
  const opened = await recruiter.request.get(href!);
  expect(opened.status()).toBe(200);
  expect(opened.headers()["content-type"]).toBe("application/pdf");
  expect(opened.headers()["cache-control"]).toContain("no-store");
  expect(Buffer.compare(await opened.body(), pdf("CV-9001"))).toBe(0);

  // HR reads it too. A manager without a question and a coordinator get no
  // content.
  expect((await hr.request.get(href!)).status()).toBe(200);
  const coordinator = await as(browser, "Coordinator");
  for (const [page, status] of [
    [manager, 404],
    [coordinator, 403],
  ] as const) {
    const denied = await page.request.get(href!);
    expect(denied.status()).toBe(status);
    expect((await denied.body()).length).toBe(0);
  }
  await manager.goto("/workspace/campaigns/" + campaign.id);
  await expect(
    manager.getByRole("heading", { name: "No access to applications" }),
  ).toBeVisible();
  await expect(manager.getByText("CV-9001")).toHaveCount(0);
});
