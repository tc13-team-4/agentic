import { expect, test } from "@playwright/test";
import { campaignWith, textPdf } from "./evidence";
import { call } from "./launch";
import { as, signIn } from "./staffing";

test.skip(!!process.env.PREVIEW_ONLY, "Needs authenticated accounts");

const cvs: Record<string, Buffer> = {
  // Python in the banking job, in French.
  "CV-9211": textPdf([
    [
      ["Camille Fauxnom", 22],
      ["Experience professionnelle", 14],
      ["Ingenieur donnees, Banque Fictive, 2020 - 2022", 10],
      ["Controles des virements en Python", 10],
    ],
  ]),
  // A bank teller with a Python course and an unrelated project.
  "CV-9212": textPdf([
    [
      ["Avery Synthname", 22],
      ["Work Experience", 14],
      ["Teller, Synthetic Bank, 2019 - 2021", 10],
      ["Customer service at the counter", 10],
      ["Education", 14],
      ["Python course, 2022", 10],
      ["Projects", 14],
      ["Python chess game", 10],
    ],
  ]),
};

test("a recruiter edits and clears the filters read from a question", async ({
  browser,
  page: manager,
}) => {
  test.setTimeout(400000);
  await signIn(manager, "Department manager");
  const hr = await as(browser, "HR director");
  const recruiter = await as(browser, "Recruiter");
  const campaign = await campaignWith(cvs, manager, hr, recruiter);
  const stages = async () => {
    const list = await call(
      recruiter,
      "GET",
      `campaigns/${campaign.id}/applications`,
    );
    return (await list.json()).applications.map(
      (a: { status: string; screening_version: number }) => [
        a.status,
        a.screening_version,
      ],
    );
  };
  const before = await stages();

  await recruiter.goto("/workspace/campaigns/" + campaign.id);
  const evidence = recruiter.getByRole("region", { name: "CV evidence" });
  const ask = async (question: string) => {
    await evidence.getByLabel("Ask the CVs").fill(question);
    await evidence.getByRole("button", { name: "Search" }).click();
    await expect(recruiter).toHaveURL(
      (url) => url.searchParams.get("ask") === question,
    );
  };
  await ask("Who has professional Python work in banking?");

  // The question becomes visible filters, kept in the URL.
  const filters = evidence.getByRole("form", { name: "Search filters" });
  const keywords = filters.getByLabel("Keywords, separated by commas");
  const work = filters.getByRole("checkbox", { name: "Work experience" });
  const same = filters.getByRole("checkbox", {
    name: "In the same job or project",
  });
  await expect(keywords).toHaveValue("Python, banking");
  await expect(work).toBeChecked();
  await expect(
    filters.getByRole("checkbox", { name: "Training" }),
  ).not.toBeChecked();
  await expect(same).toBeChecked();

  // Only the banking job matches. The teller's course and game do not.
  const matching = evidence.getByRole("region", { name: "Matching CVs" });
  const partial = evidence.getByRole("region", { name: "Partial evidence" });
  await expect(matching.getByRole("heading", { level: 4 })).toHaveText([
    "CV-9211",
  ]);
  await expect(matching.getByText("Controles des virements")).toBeVisible();
  await expect(partial.getByRole("heading", { level: 4 })).toHaveText([
    "CV-9212",
  ]);
  await expect(partial).toContainText(/python: .*outside your filters/);
  await expect(partial.getByText("chess game")).toHaveCount(0);
  await recruiter.reload();
  await expect(same).toBeChecked();

  // Edited: any kind of evidence, used anywhere in the CV.
  await work.uncheck();
  await same.uncheck();
  await filters.getByRole("button", { name: "Apply filters" }).click();
  await expect(matching.getByRole("heading", { level: 4 })).toHaveCount(2);
  await expect(matching).toContainText("A combined use is not established.");
  await expect(keywords).toHaveValue("Python, banking");

  // A stage named in the question applies to the list as well, and can go.
  await ask("Shortlisted candidates with Python");
  await expect(filters).toContainText("Stage: Shortlisted");
  await expect(evidence.getByLabel("Exact counts")).toContainText(
    "0 CVs searched",
  );
  await expect(
    recruiter
      .getByRole("form", { name: "Filter applications" })
      .getByLabel("Stage"),
  ).toHaveValue("shortlisted");
  await filters.getByRole("link", { name: "Remove the stage filter" }).click();
  await expect(evidence.getByLabel("Exact counts")).toContainText(
    "2 CVs searched",
  );

  await filters.getByRole("link", { name: "Clear filters" }).click();
  await expect(keywords).toHaveValue("");
  await expect(evidence.getByLabel("Ask the CVs")).toHaveValue(
    "Shortlisted candidates with Python",
  );
  expect(new URL(recruiter.url()).searchParams.has("kw")).toBe(false);
  // Searching and filtering decided nothing.
  expect(await stages()).toEqual(before);

  const denied = await call(
    manager,
    "POST",
    `campaigns/${campaign.id}/evidence/filters`,
    { question: "Python" },
  );
  expect(denied.status()).toBe(403);
  expect((await denied.body()).length).toBe(0);
});
