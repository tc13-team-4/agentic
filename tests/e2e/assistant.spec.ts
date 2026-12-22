import { expect, test, type Page } from "@playwright/test";

// Runs without Qwen, so status answers and the audited save must work alone.
// tests/connected/assistant.spec.ts covers the preview card.
test.skip(!!process.env.PREVIEW_ONLY, "Requires sign-in and a database");

const api = process.env.API_URL ?? "http://127.0.0.1:8080";
const click = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();

async function signIn(page: Page, role: string) {
  await page.goto("/");
  await click(page, role);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  const cookies = await page.context().cookies();
  const token = cookies.find(({ name }) => name === "doxa-session")!.value;
  return { Authorization: "Bearer " + token };
}
const panel = (page: Page) =>
  page.getByRole("dialog", { name: "Workspace assistant" });
async function ask(page: Page, text: string) {
  if (!(await panel(page).isVisible())) await click(page, "Assistant");
  await page.getByLabel("Message the assistant").fill(text);
  await click(page, "Send message");
  await expect(page.getByLabel("Message the assistant")).toHaveValue("");
  await expect(panel(page).getByText("Working on it…")).toHaveCount(0);
}

test("status links to the manager's own draft and an assisted save is audited without its content", async ({
  page,
  browser,
}) => {
  const title = "Fleet Planner " + crypto.randomUUID().slice(0, 8);
  const id = crypto.randomUUID();
  const url = `${api}/v1/staffing-requests/${id}`;
  const content = {
    jobTitle: title,
    department: "Sales",
    justification: "",
    targetDate: "2099-04-01",
    vacancies: [{ location: "Oran", count: "2" }],
    responsibilities: [],
    essential: [],
    preferred: [],
    trainable: [],
    criteria: [],
  };
  const manager = await signIn(page, "Department manager");
  const create = await page.request.put(url, {
    headers: manager,
    data: { version: 0, content },
  });
  expect(create.status()).toBe(200);

  await ask(page, `What is the status of ${title}?`);
  await expect(panel(page)).toContainText(`${title} is a draft`);
  await panel(page)
    .getByRole("link", { name: "Open " + title })
    .click();
  await expect(page.getByLabel("Job title")).toHaveValue(title);
  await ask(page, `Change the target date of ${title}`);
  await expect(panel(page)).toContainText("Nothing was changed.");
  await expect(
    page.getByRole("button", { name: "Confirm and save" }),
  ).toHaveCount(0);

  const hrPage = await (await browser.newContext()).newPage();
  const hr = await signIn(hrPage, "HR director");
  await ask(hrPage, `Status of ${title}`);
  await expect(panel(hrPage).locator(".assistant-reply")).toHaveCount(1);
  await expect(
    panel(hrPage).locator(".assistant-reply").getByText(title),
  ).toHaveCount(0);

  // What the card sends after the manager confirms, twice.
  const data = {
    version: 1,
    content: { ...content, targetDate: "2099-05-02" },
    assisted: true,
  };
  expect((await page.request.put(url, { headers: hr, data })).status()).toBe(
    403,
  );
  for (let attempt = 0; attempt < 2; attempt++) {
    const saved = await page.request.put(url, { headers: manager, data });
    expect((await saved.json()).version).toBe(2);
  }
  await hrPage.goto("/workspace/audit?record=" + id);
  const events = hrPage
    .getByRole("list", { name: "Recorded events" })
    .getByRole("listitem");
  await expect(events).toHaveCount(1);
  await expect(events).toContainText(
    "Staffing request assistant edit confirmed",
  );
  await expect(events).toContainText("Nassim, Department manager");
  await expect(events).toContainText("AI assistant");
  await expect(hrPage.getByText(title)).toHaveCount(0);
  await hrPage.context().close();
});

test("without Qwen a new hiring need points to the form, and only a manager gets it", async ({
  page,
  browser,
}) => {
  const need = "We need two backend developers in Algiers next month.";
  await signIn(page, "Department manager");
  await ask(page, need);
  await expect(panel(page)).toContainText("Nothing was filled in.");
  await expect(
    page.getByRole("button", { name: "Add to the form" }),
  ).toHaveCount(0);
  await panel(page).getByRole("link", { name: "New staffing request" }).click();
  await expect(page.getByLabel("Job title")).toHaveValue("");
  await ask(page, "Write the job posting for me");
  await expect(panel(page)).toContainText("I can’t write a job posting");

  const hrPage = await (await browser.newContext()).newPage();
  await signIn(hrPage, "HR director");
  await ask(hrPage, need);
  await expect(panel(hrPage)).toContainText("I can’t do that here.");
  await expect(
    panel(hrPage).getByRole("link", { name: "New staffing request" }),
  ).toHaveCount(0);
  await hrPage.context().close();
});

test("roles without actions have no assistant and FastAPI refuses direct calls", async ({
  page,
}) => {
  await signIn(page, "Recruiter");
  await expect(page.getByRole("button", { name: "Assistant" })).toHaveCount(0);
  const direct = await page.request.post(
    "http://127.0.0.1:8000/assistant/chat",
    { data: { messages: [{ role: "user", content: "status" }] } },
  );
  expect(direct.status()).toBe(403);
});
