import { expect, type Page, type Browser } from "@playwright/test";
export const click = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();

export async function signIn(page: Page, role: string) {
  await page.goto("/");
  await click(page, role);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}
export async function as(browser: Browser, role: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, role);
  return page;
}
export async function add(page: Page, label: string, value: string) {
  const input = page.getByLabel(label, { exact: true });
  await input.fill(value);
  await input.press("Enter");
}
/** Demo accounts keep their requests between runs, so each test uses its own title. */
export const uniqueTitle = () =>
  "Account Manager " + crypto.randomUUID().slice(0, 8);
export const row = (page: Page, title: string) =>
  page.getByRole("listitem").getByRole("button", { name: title });
export const saved = (page: Page) =>
  expect(page.getByText("Draft saved", { exact: true })).toBeVisible();

export async function hiringNeed(page: Page, title: string) {
  await click(page, "New request");
  await page.getByLabel("Job title").fill(title);
  await page
    .getByLabel("Hiring justification")
    .fill("Two new contracts need dedicated account coverage.");
  await page.getByLabel("Target date").fill("2099-04-01");
  await page.getByLabel("Location 1", { exact: true }).fill("Oran");
  await page.getByLabel("Vacancies 1").fill("2");
  await click(page, "Add location");
  await page.getByLabel("Location 2", { exact: true }).fill("Tlemcen");
}
export async function requirements(page: Page) {
  await click(page, "Requirements");
  await add(page, "New responsibility", "Manage accounts and renewals.");
  await add(page, "Essential skills", "French, English");
  await add(page, "Trainable skills", "CRM");
}
