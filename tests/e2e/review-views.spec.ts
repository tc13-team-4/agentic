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
  Buffer.from(`%PDF-1.4\n% synthetic review views test ${id}\n%%EOF\n`);
const sources = ["CV-9301", "CV-9302", "CV-9303", "CV-9304", "CV-9305"];

function importSynthetic(reference: string, actor: string) {
  const dir = mkdtempSync(join(tmpdir(), "doxa-views-"));
  try {
    mkdirSync(join(dir, "archive"));
    const manifest = sources.map((source_id) => {
      const bytes = pdf(source_id);
      writeFileSync(join(dir, "archive", source_id + ".pdf"), bytes);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      return { source_id, sha256, pages: 1, status: "readable", reason: "ok" };
    });
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({ schema_version: 1, sources: manifest }),
    );
    writeFileSync(
      join(dir, "mapping.csv"),
      "source_id,opening,profile_version\n" +
        sources.map((id) => id + ",views,1").join("\n"),
    );
    const result = spawnSync(
      "cargo",
      [
        ["run", "-q", "--manifest-path", "services/api/Cargo.toml", "--"],
        ["import", "--archive", join(dir, "archive")],
        ["--manifest", join(dir, "manifest.json")],
        ["--mapping", join(dir, "mapping.csv")],
        ["--opening", "views=" + reference, "--actor", actor],
      ].flat(),
      { encoding: "utf8", env: process.env, timeout: 300000 },
    );
    expect(result.status).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const fitsWidth = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

test("a recruiter keeps the place across table, split and Kanban views", async ({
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
  importSynthetic(campaign.reference, me.id);
  const listed = (await (
    await call(recruiter, "GET", "campaigns/" + campaign.id + "/applications")
  ).json()) as {
    applications: {
      id: string;
      source_id: string;
      screening_version: number;
    }[];
  };
  const idOf = (source: string) =>
    listed.applications.find((a) => a.source_id === source)!.id;
  const page = "/workspace/campaigns/" + campaign.id;

  // Switching views keeps the filters and the open application.
  await recruiter.goto(page + "?q=cv-930&sort=source&order=asc");
  await recruiter.getByRole("link", { name: "CV-9302", exact: true }).click();
  const panel = (source: string) =>
    recruiter.getByRole("region", { name: "Application " + source });
  await expect(panel("CV-9302").locator("iframe")).toBeVisible();
  await expect(recruiter).toHaveURL(/view=split/);
  const views = recruiter.getByRole("navigation", { name: "Views" });
  await views.getByRole("link", { name: "Kanban" }).click();
  await expect(recruiter).toHaveURL(/view=kanban/);
  await expect(recruiter).toHaveURL(/q=cv-930/);
  await expect(recruiter).toHaveURL(new RegExp("open=" + idOf("CV-9302")));
  const column = (name: string) =>
    recruiter.getByRole("region", { name, exact: true });
  await expect(column("Received").getByRole("listitem")).toHaveCount(5);
  await expect(
    column("Received")
      .locator("li[aria-current]")
      .filter({ hasText: "CV-9302" }),
  ).toHaveCount(1);
  await views.getByRole("link", { name: "Table" }).click();
  const current = recruiter.locator("tbody tr[aria-current]");
  await expect(current).toContainText("CV-9302");
  await recruiter.reload();
  await expect(current).toContainText("CV-9302");
  await expect(
    recruiter
      .getByRole("form", { name: "Filter applications" })
      .getByLabel("Search"),
  ).toHaveValue("cv-930");

  // Keys move, open, close and decide. Typing in a field moves nothing.
  await recruiter.keyboard.press("j");
  await expect(current).toContainText("CV-9303");
  await expect(current.getByRole("link")).toBeFocused();
  await recruiter.keyboard.press("k");
  await expect(current).toContainText("CV-9302");
  await recruiter.keyboard.press("ArrowDown");
  await expect(current).toContainText("CV-9303");
  await recruiter.evaluate(() =>
    (document.activeElement as HTMLElement).blur(),
  );
  await recruiter.keyboard.press("Enter");
  await expect(panel("CV-9303").locator("iframe")).toBeVisible();
  await recruiter.keyboard.press("j");
  await expect(panel("CV-9304")).toBeVisible();
  await recruiter.keyboard.press("Escape");
  await expect(recruiter).toHaveURL(/view=table/);
  await expect(current).toContainText("CV-9304");
  const search = recruiter
    .getByRole("form", { name: "Filter applications" })
    .getByLabel("Search");
  await search.press("j");
  await expect(current).toContainText("CV-9304");
  await search.blur();
  await recruiter.keyboard.press("d");
  const dialog = recruiter.getByRole("dialog");
  await expect(dialog).toContainText("Screening decision for CV-9304");
  const record = dialog.getByRole("button", { name: "Record decision" });
  await expect(record).toBeDisabled();
  await dialog.getByLabel("Reason").fill("Clear renewals evidence");
  await record.click();
  await expect(dialog).toBeHidden();
  await expect(current).toContainText("Shortlisted");

  // Kanban columns hold each application at its own stage. A move asks for a reason.
  await views.getByRole("link", { name: "Kanban" }).click();
  await expect(column("Shortlisted")).toContainText("CV-9304");
  await expect(column("Received").getByRole("listitem")).toHaveCount(4);
  const card = (source: string) =>
    recruiter.getByRole("listitem").filter({ hasText: source });
  await card("CV-9301").dragTo(column("Rejected"), {
    sourcePosition: { x: 60, y: 4 },
  });
  await expect(dialog).toContainText("Screening decision for CV-9301");
  await expect(dialog.getByRole("radio", { name: "Reject" })).toBeChecked();
  await expect(record).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(column("Received")).toContainText("CV-9301");
  await card("CV-9301").dragTo(column("Rejected"), {
    sourcePosition: { x: 60, y: 4 },
  });
  await dialog.getByLabel("Reason").fill("No account management");
  await record.click();
  await expect(column("Rejected")).toContainText("CV-9301");
  await expect(column("Shortlisted")).toContainText("CV-9304");
  await expect(column("Received").getByRole("listitem")).toHaveCount(3);

  // A decision made elsewhere first is refused and says so.
  await card("CV-9305")
    .getByRole("button", { name: "Decide on CV-9305" })
    .click();
  const stale = listed.applications.find((a) => a.source_id === "CV-9305")!;
  const first = await call(
    recruiter,
    "POST",
    `applications/${stale.id}/screening`,
    { version: stale.screening_version, outcome: "deferred", reason: null },
  );
  expect(first.status()).toBe(200);
  await dialog.getByLabel("Reason").fill("Strong fit");
  await record.click();
  await expect(dialog.getByRole("alert")).toContainText("This changed");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await recruiter.reload();
  await expect(column("Deferred")).toContainText("CV-9305");

  // HR sees every view without decision controls, and is refused by the server.
  for (const view of ["table", "split", "kanban"]) {
    await hr.goto(`${page}?view=${view}&open=${idOf("CV-9302")}`);
    await expect(hr.getByText("CV-9304").first()).toBeVisible();
    await expect(hr.getByRole("button", { name: /^Decide on/ })).toHaveCount(0);
    await expect(hr.getByRole("checkbox")).toHaveCount(0);
    await expect(hr.locator("[draggable=true]")).toHaveCount(0);
    await hr.keyboard.press("d");
    await expect(hr.getByRole("dialog")).toHaveCount(0);
  }
  const second = listed.applications.find((a) => a.source_id === "CV-9302")!;
  const denied = await call(hr, "POST", `applications/${second.id}/screening`, {
    version: second.screening_version,
    outcome: "shortlisted",
    reason: "Not mine to decide",
  });
  expect(denied.status()).toBe(403);

  // A record outside the account or the campaign opens in no view.
  await manager.goto(`${page}?view=kanban&open=${idOf("CV-9302")}`);
  await expect(
    manager.getByRole("heading", { name: "No access to applications" }),
  ).toBeVisible();
  await expect(manager.getByText("CV-9302")).toHaveCount(0);
  await recruiter.goto(`${page}?view=split&open=${crypto.randomUUID()}`);
  await expect(
    recruiter.getByRole("heading", { name: "Application not available" }),
  ).toBeVisible();

  // On a phone every view fits the width and keeps its controls.
  await recruiter.setViewportSize({ width: 390, height: 844 });
  for (const view of ["kanban", "split", "table"]) {
    await recruiter.goto(`${page}?view=${view}&open=${idOf("CV-9302")}`);
    await expect(
      recruiter.getByRole("button", { name: "Decide on CV-9302" }),
    ).toBeVisible();
    expect(await fitsWidth(recruiter)).toBe(true);
  }
});
