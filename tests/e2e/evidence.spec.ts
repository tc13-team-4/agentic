import { expect, test } from "@playwright/test";
import { campaignWith, textPdf } from "./evidence";
import { call } from "./launch";
import { as, signIn } from "./staffing";

test.skip(!!process.env.PREVIEW_ONLY, "Needs authenticated accounts");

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
test("a recruiter asks in English and opens the cited page of a French CV", async ({
  browser,
  page: manager,
}) => {
  test.setTimeout(400000);
  await signIn(manager, "Department manager");
  const hr = await as(browser, "HR director");
  const recruiter = await as(browser, "Recruiter");
  const campaign = await campaignWith(cvs, manager, hr, recruiter);

  await recruiter.goto("/workspace/campaigns/" + campaign.id);
  const evidence = recruiter.getByRole("region", { name: "CV evidence" });
  await evidence
    .getByLabel("Ask the CVs")
    .fill("Which CVs mention Power BI and banking?");
  await evidence.getByRole("button", { name: "Search" }).click();
  await expect(recruiter).toHaveURL(/ask=/);

  // Exact counts, and claims that stay unconfirmed when contexts differ.
  const counts = evidence.getByLabel("Exact counts");
  await expect(counts).toContainText("2 CVs searched");
  await expect(counts.getByRole("row", { name: "power bi 2" })).toBeVisible();
  await expect(
    counts.getByRole("row", { name: "All in the same CV 2" }),
  ).toBeVisible();
  await expect(
    counts.getByRole("row", { name: "All in the same job or project 0" }),
  ).toBeVisible();
  await expect(
    evidence.getByText("A combined use is not established."),
  ).toHaveCount(2);
  await expect(
    evidence.getByText("power bi: Separate projects, page 2"),
  ).toBeVisible();
  await expect(
    evidence.getByText("banking: Work experience, page 1"),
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
  await evidence.getByRole("link", { name: /CV-9202, page 2/ }).click();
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
