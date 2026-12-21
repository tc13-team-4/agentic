import { expect, type Page } from "@playwright/test";

export async function fillPosting(page: Page) {
  await page
    .getByLabel("Job description")
    .fill("Support customers across western Algeria.");
  await page.getByLabel("Employment terms").fill("Permanent, full time");
  await page.getByLabel("Required documents").fill("Resume\nCover letter");
  await page
    .getByLabel("Application instructions")
    .fill("Send your application to the Sales department.");
  await page.getByLabel("Job boards", { exact: true }).check();
  await page
    .getByLabel("Reason for Job boards")
    .fill("Reach experienced account managers.");
}

export async function fillRubric(page: Page) {
  for (const skill of ["French", "English"]) {
    const criterion = page
      .locator(".criteria details:visible")
      .filter({ has: page.getByText(skill, { exact: true }) });
    if (await criterion.count())
      await criterion
        .first()
        .locator("..")
        .getByRole("button", { name: /Edit criterion/ })
        .click();
    else await page.getByRole("button", { name: "Add criterion" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("combobox", { name: "Skill" }).selectOption(skill);
    await dialog
      .getByRole("textbox", { name: "Criterion", exact: true })
      .fill("Explain a renewal in " + skill);
    await dialog
      .getByRole("combobox", { name: "Method" })
      .selectOption("Role-play");
    for (const [i, text] of [
      "Cannot describe terms",
      "Names a term without context",
      "Explains key terms",
      "Addresses concerns clearly",
      "Negotiates a clear renewal",
    ].entries()) {
      await dialog.getByLabel("Score " + (i + 1)).fill(text);
    }
    await dialog.getByRole("button", { name: "Apply criterion" }).click();
  }
}

export async function submitPreparation(page: Page) {
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await page.getByRole("button", { name: "Submit for HR review" }).click();
  await page.getByRole("button", { name: "Confirm submission" }).click();
  await expect(
    page.getByText("Submitted for HR review", { exact: true }),
  ).toBeVisible();
}
