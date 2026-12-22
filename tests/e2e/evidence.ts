import { expect, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { call, preparedLaunch } from "./launch";
import { uniqueTitle } from "./staffing";

// Synthetic CVs only. The real archive is never used in tests.
type Line = [string, number];

/** A small text PDF. MuPDF rebuilds the missing cross-reference table. */
export function textPdf(pages: Line[][]) {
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

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const cargo = (args: string[]) =>
  spawnSync(
    "cargo",
    ["run", "-q", "--manifest-path", "services/api/Cargo.toml", "--", ...args],
    { encoding: "utf8", env: process.env, timeout: 300000 },
  );

/** Imports the CVs into a campaign and indexes them with the test embedder. */
function importAndIndex(
  cvs: Record<string, Buffer>,
  reference: string,
  actor: string,
) {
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
    expect(JSON.parse(imported.stdout).counts).toMatchObject({
      created: sources.length,
    });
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
  for (const id of Object.keys(cvs)) expect(report.failed).not.toContain(id);
}

/** A launched campaign of its recruiter, with these CVs imported and indexed. */
export async function campaignWith(
  cvs: Record<string, Buffer>,
  manager: Page,
  hr: Page,
  recruiter: Page,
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
  importAndIndex(cvs, campaign.reference, me.id);
  return campaign as { id: string; title: string };
}
