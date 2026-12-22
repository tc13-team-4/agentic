import { expect, test } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { call, preparedLaunch } from "./launch";
import { as, signIn, uniqueTitle } from "./staffing";

test.skip(!!process.env.PREVIEW_ONLY, "Needs authenticated accounts");

// Synthetic CVs only. The real archive is never used in tests.
type Line = [string, number];

/** A small text PDF. MuPDF rebuilds the missing cross-reference table. */
function textPdf(pages: Line[][]) {
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  const kids: number[] = [];
  for (const lines of pages) {
    let y = 790;
    const stream = lines
      .map(([text, size]) => {
        const line = `BT /F1 ${size} Tf 60 ${y} Td (${text}) Tj ET\n`;
        y -= size + 12;
        return line;
      })
      .join("");
    objects.push(`<</Length ${stream.length}>>\nstream\n${stream}endstream`);
    kids.push(objects.length + 1);
    objects.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${objects.length} 0 R>>`,
    );
  }
  objects[1] = `<</Type/Pages/Kids[${kids.map((k) => k + " 0 R").join(" ")}]/Count ${pages.length}>>`;
  const body = objects.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj\n`).join("");
  return Buffer.from(`%PDF-1.4\n${body}trailer\n<</Root 1 0 R>>\n%%EOF\n`);
}

const cvs: Record<string, Buffer> = {
  // Power BI at work, banking in a separate project.
  "CV-9201": textPdf([
    [
      ["Avery Synthname", 22],
      ["avery.synthname@example.org", 10],
      ["Work Experience", 14],
      ["Built Power BI dashboards for telecom reporting", 10],
      ["Projects", 14],
      ["E-banking survey during a hackathon", 10],
    ],
  ]),
  // French: banking scripts on page 1, a Power BI project on page 2.
  "CV-9202": textPdf([
    [
      ["Camille Fauxnom", 22],
      ["Experience professionnelle", 14],
      ["Scripts de controle des transactions banking", 10],
    ],
    [
      ["Projets", 14],
      ["Analyse de l attrition des employes avec Power BI", 10],
    ],
  ]),
};
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const cargo = (args: string[]) =>
  spawnSync(
    "cargo",
    ["run", "-q", "--manifest-path", "services/api/Cargo.toml", "--", ...args],
    { encoding: "utf8", env: process.env, timeout: 300000 },
  );

function importAndIndex(reference: string, actor: string) {
  const dir = mkdtempSync(join(tmpdir(), "doxa-evidence-"));
  try {
    mkdirSync(join(dir, "archive"));
    const sources = Object.entries(cvs).map(([id, bytes]) => {
      writeFileSync(join(dir, "archive", id + ".pdf"), bytes);
      return {
        source_id: id,
        sha256: sha(bytes),
        pages: 1,
        status: "readable",
        reason: "ok",
      };
    });
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({ schema_version: 1, sources }),
    );
    writeFileSync(
      join(dir, "mapping.csv"),
      "source_id,opening,profile_version\n" +
        sources.map((s) => s.source_id + ",evidence,1").join("\n"),
    );
    const imported = cargo([
      "import",
      ...[
        "--archive",
        join(dir, "archive"),
        "--manifest",
        join(dir, "manifest.json"),
      ],
      ...[
        "--mapping",
        join(dir, "mapping.csv"),
        "--opening",
        "evidence=" + reference,
      ],
      ...["--actor", actor],
    ]);
    expect(JSON.parse(imported.stdout).counts).toMatchObject({ created: 2 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const python =
    process.platform === "win32"
      ? "services/ai/.venv/Scripts/python.exe"
      : "services/ai/.venv/bin/python";
  // Other specs' placeholder files fail to parse here, which is expected.
  const indexed = cargo(["index", "--python", python, "--embedder", "hash-1"]);
  const report = JSON.parse(indexed.stdout);
  expect(report.failed).not.toContain("CV-9201");
  expect(report.failed).not.toContain("CV-9202");
}

test("a recruiter asks in English and opens the cited page of a French CV", async ({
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
  importAndIndex(campaign.reference, me.id);

  await recruiter.goto("/workspace/campaigns/" + campaign.id);
  const evidence = recruiter.getByRole("region", { name: "CV evidence" });
  await evidence
    .getByLabel("Ask the CVs")
    .fill("Which CVs mention Power BI and banking?");
  await evidence.getByRole("button", { name: "Search" }).click();
  await expect(recruiter).toHaveURL(/ask=/);

  // Exact counts, and claims that stay unconfirmed when contexts differ.
  const counts = evidence.getByLabel("Exact counts");
  await expect(counts).toContainText(
    "over the 2 CVs you can open here: 2 indexed",
  );
  await expect(counts.getByRole("row", { name: "power bi 2" })).toBeVisible();
  await expect(
    counts.getByRole("row", { name: "All keywords in the same CV 2" }),
  ).toBeVisible();
  await expect(
    evidence.getByText("A combined use is not established."),
  ).toHaveCount(2);
  await expect(
    evidence.getByRole("heading", { name: "Separate projects" }),
  ).toBeVisible();
  await expect(
    evidence.getByRole("heading", { name: "Work experience" }),
  ).toBeVisible();
  // Without the model, local search still cites and says so.
  await expect(
    evidence.getByText(/The summary is (unavailable|switched off)/),
  ).toBeVisible();
  // Redacted before indexing: no name or contact is shown.
  await expect(
    evidence.getByText(/Synthname|example\.org|Fauxnom/),
  ).toHaveCount(0);

  // The French CV's citation opens its PDF at page 2 with the marker.
  await evidence.getByRole("link", { name: /CV-9202 · page 2/ }).click();
  const panel = recruiter.getByRole("region", { name: "Application CV-9202" });
  const marker = panel.getByRole("note", { name: "Cited passage" });
  await expect(marker).toContainText("page 2 · Separate projects");
  await expect(
    marker.getByRole("img", { name: "Highlighted area on page 2" }),
  ).toBeVisible();
  expect(await panel.locator("iframe").getAttribute("src")).toMatch(/#page=2$/);
  await recruiter.reload();
  await expect(marker).toBeVisible();

  // Roles without CV access are denied by the API, with nothing returned.
  const denied = await call(
    manager,
    "POST",
    `campaigns/${campaign.id}/evidence`,
    {
      question: "Power BI",
    },
  );
  expect(denied.status()).toBe(403);
  expect((await denied.body()).length).toBe(0);
});
