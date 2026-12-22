import { expect, test, type Locator, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { call, preparedLaunch } from "./launch";
import { as, signIn, uniqueTitle } from "./staffing";

test.skip(!!process.env.PREVIEW_ONLY, "Needs authenticated accounts");

// Synthetic files only. The real archive is never linked to the demo candidate.
const pdf = (id: string) =>
  Buffer.from(`%PDF-1.4\n% synthetic candidate test ${id}\n%%EOF\n`);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

async function activeCampaign(
  manager: Page,
  hr: Page,
  recruiter: Page,
  title: string,
) {
  const id = await preparedLaunch(title, manager, hr, recruiter);
  const path = "staffing-requests/" + id + "/launch";
  const approve = { revision: 1, outcome: "approved", reason: "Matches" };
  expect((await call(hr, "POST", path + "/review", approve)).status()).toBe(
    200,
  );
  const used = { revision: 1, channels: ["Internal"] };
  expect((await call(recruiter, "POST", path, used)).status()).toBe(200);
  const campaigns = await (await call(recruiter, "GET", "campaigns")).json();
  return campaigns.find((c: { title: string }) => c.title === title) as {
    id: string;
    reference: string;
  };
}

/** Files one application per source, linked to the given candidate or none. */
function importFor(
  actor: string,
  rows: [source: string, opening: string, candidate: string][],
  openings: Record<string, string>,
) {
  const dir = mkdtempSync(join(tmpdir(), "doxa-e2e-"));
  try {
    mkdirSync(join(dir, "archive"));
    for (const [source] of rows)
      writeFileSync(join(dir, "archive", source + ".pdf"), pdf(source));
    const sources = rows.map(([source_id]) => ({
      source_id,
      sha256: sha(pdf(source_id)),
      pages: 1,
      status: "readable",
      reason: "ok",
    }));
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({ schema_version: 1, sources }),
    );
    writeFileSync(
      join(dir, "mapping.csv"),
      "source_id,opening,profile_version,candidate_id\n" +
        rows.map(([s, o, c]) => `${s},${o},1,${c}`).join("\n"),
    );
    const args = [
      ["--archive", join(dir, "archive")],
      ["--manifest", join(dir, "manifest.json")],
      ["--mapping", join(dir, "mapping.csv")],
      ...Object.entries(openings).map(([o, r]) => ["--opening", o + "=" + r]),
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
    expect(result.status, result.stderr).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const boxes = async (steps: Locator) =>
  Promise.all((await steps.all()).map(async (s) => (await s.boundingBox())!));

test("a candidate tracks two applications on desktop and phone", async ({
  browser,
  page: manager,
}) => {
  test.setTimeout(400000);
  await signIn(manager, "Department manager");
  const hr = await as(browser, "HR director");
  const recruiter = await as(browser, "Recruiter");
  const sarah = await as(browser, "Candidate");
  const [first, second] = [uniqueTitle(), uniqueTitle()];
  const a = await activeCampaign(manager, hr, recruiter, first);
  const b = await activeCampaign(manager, hr, recruiter, second);
  const me = async (page: Page) =>
    (await (await call(page, "GET", "me")).json()).id;
  const [cvA, cvB, cvOther] = ["CV-9101", "CV-9102", "CV-9103"];
  importFor(
    await me(recruiter),
    [
      [cvA, "alpha", await me(sarah)],
      [cvB, "beta", await me(sarah)],
      [cvOther, "alpha", ""],
    ],
    { alpha: a.reference, beta: b.reference },
  );

  await sarah.setViewportSize({ width: 1280, height: 900 });
  await sarah.goto("/workspace");
  await expect(
    sarah.getByRole("heading", { name: "My applications" }),
  ).toBeVisible();
  const card = (title: string) =>
    sarah.getByRole("article", { name: title, exact: true });
  for (const [title, own, not, reference] of [
    [first, cvA, cvB, a.reference],
    [second, cvB, cvA, b.reference],
  ]) {
    await expect(card(title)).toContainText(reference);
    await expect(card(title)).toContainText("Received");
    await expect(card(title).getByText("Next step")).toBeVisible();
    await expect(
      card(title).getByRole("link", { name: own + ".pdf" }),
    ).toBeVisible();
    await expect(
      card(title).getByRole("link", { name: not + ".pdf" }),
    ).toHaveCount(0);
  }
  await expect(sarah.getByText(cvOther)).toHaveCount(0);

  // Desktop: steps side by side. Phone: dated steps stacked.
  const steps = card(first)
    .getByRole("list", { name: "Progress" })
    .getByRole("listitem");
  await expect(steps).toHaveCount(3);
  await expect(steps.first()).toHaveAttribute("aria-current", "step");
  let [one, two, three] = await boxes(steps);
  expect(Math.abs(one.y - two.y)).toBeLessThan(2);
  expect(two.x).toBeGreaterThan(one.x + one.width - 1);
  expect(three.x).toBeGreaterThan(two.x);
  await sarah.setViewportSize({ width: 375, height: 800 });
  [one, two, three] = await boxes(steps);
  expect(Math.abs(one.x - two.x)).toBeLessThan(2);
  expect(two.y).toBeGreaterThan(one.y + one.height - 1);
  expect(three.y).toBeGreaterThan(two.y);
  await expect(steps.first()).toContainText(/\d{4}/);

  // Her own file opens. Another application's record and file return nothing.
  const href = await card(first)
    .getByRole("link", { name: cvA + ".pdf" })
    .getAttribute("href");
  const opened = await sarah.request.get(href!);
  expect(opened.status()).toBe(200);
  expect(Buffer.compare(await opened.body(), pdf(cvA))).toBe(0);
  const listed = await (
    await call(recruiter, "GET", `campaigns/${a.id}/applications`)
  ).json();
  const other = listed.applications.find(
    (x: { source_id: string }) => x.source_id === cvOther,
  );
  for (const response of [
    await sarah.request.get(
      `/workspace/documents/${other.id}/${other.documents[0].id}`,
    ),
    await call(sarah, "GET", "me/applications/" + other.id),
  ]) {
    expect(response.status()).toBe(404);
    expect((await response.body()).length).toBe(0);
  }
  expect((await call(recruiter, "GET", "me/applications")).status()).toBe(403);
});
