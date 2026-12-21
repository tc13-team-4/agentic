import { expect, test, type Page } from "@playwright/test";

test.skip(!!process.env.PREVIEW_ONLY, "Uses authenticated workspaces");

async function enter(page: Page, role: string) {
  await page.goto("/");
  await page.getByRole("button", { name: role, exact: true }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  const token = (await page.context().cookies()).find(
    (c) => c.name === "doxa-session",
  )!.value;
  return { Authorization: "Bearer " + token };
}

test("HR sees a new submission live and loses the review action when a manager reply is needed", async ({
  page,
  browser,
}) => {
  const hr = await enter(page, "HR director");
  const managerPage = await browser.newPage();
  const manager = await enter(managerPage, "Department manager");
  await page.getByRole("link", { name: "Inbox", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Inbox", exact: true }),
  ).toBeVisible();
  const id = crypto.randomUUID();
  const url = "http://127.0.0.1:8080/v1/staffing-requests/" + id;
  const jobTitle = "Sales associate " + id.slice(0, 8);
  const content = {
    jobTitle,
    department: "Sales",
    justification: "New contract",
    targetDate: "2099-04-01",
    vacancies: [{ location: "Oran", count: "1" }],
    responsibilities: ["Manage accounts"],
    essential: ["French"],
    preferred: [],
    trainable: [],
    criteria: [],
  };
  expect(
    (
      await page.request.put(url, {
        headers: manager,
        data: { version: 0, content },
      })
    ).ok(),
  ).toBe(true);
  expect(
    (
      await page.request.post(url + "/submit", {
        headers: manager,
        data: { version: 1 },
      })
    ).ok(),
  ).toBe(true);
  const task = page.getByRole("link").filter({ hasText: jobTitle });
  await expect(task).toHaveAttribute("href", "/workspace?request=" + id);
  await expect(task).toContainText("Review request");
  expect(
    (
      await page.request.post(url + "/review", {
        headers: hr,
        data: {
          revision: 1,
          action: "clarify",
          field: "essential",
          message: "Can we teach French?",
        },
      })
    ).ok(),
  ).toBe(true);
  await expect(task).toHaveCount(0);
  await managerPage.setViewportSize({ width: 320, height: 700 });
  await managerPage.getByRole("button", { name: "Open navigation" }).click();
  await managerPage.getByRole("link", { name: "Inbox", exact: true }).click();
  const reply = managerPage.getByRole("link").filter({ hasText: jobTitle });
  await expect(reply).toContainText("Respond to HR");
  await managerPage.reload();
  await expect(reply).toHaveCount(1);
  await reply.click();
  await expect(managerPage.getByLabel("Reply to HR")).toBeVisible();
  await managerPage.close();
});

test("inbox recovers when a snapshot fails and falls back to polling when streaming is blocked", async ({
  page,
}) => {
  await enter(page, "HR director");
  await page.waitForLoadState("networkidle");
  await page.route("**/workspace/inbox-feed", (route) => route.abort(), {
    times: 1,
  });
  await page.goto("/workspace?view=inbox");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Could not load",
  );
  await expect(page.getByText(/pending · HR director/)).toBeVisible({
    timeout: 18000,
  });
  await page.route("**/workspace/inbox-feed?stream=1", (route) =>
    route.abort(),
  );
  await page.reload();
  await expect(page.getByText(/pending · HR director/)).toBeVisible();
  await page.waitForResponse(
    (response) =>
      response.url().endsWith("/workspace/inbox-feed") && response.ok(),
    { timeout: 20000 },
  );
  await page.unroute("**/workspace/inbox-feed?stream=1");
  const stream = page.waitForResponse(
    (r) => r.url().endsWith("inbox-feed?stream=1") && r.ok(),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await stream;
});

test("candidate cannot subscribe or open internal tasks", async ({ page }) => {
  await enter(page, "Candidate");
  await expect(page.getByRole("link", { name: "Inbox" })).toHaveCount(0);
  for (const path of [
    "/workspace/inbox-feed",
    "/workspace/inbox-feed?stream=1",
  ]) {
    expect((await page.request.get(path)).status()).toBe(403);
  }
  await page.goto("/workspace?view=inbox");
  await expect(
    page.getByRole("heading", { name: "Page unavailable" }),
  ).toBeVisible();
});
test("a slow inbox read survives the next live check",async({page})=>{
 await enter(page,"HR director");
 let reads=0;
 await page.route("**/workspace/inbox-feed", async route=>{
   reads++;
   const snapshot=await route.fetch();
   // Keep the response in flight across the seven-second stream heartbeat.
   await new Promise(resolve=>setTimeout(resolve,8100));
   await route.fulfill({response:snapshot});
 });
 await page.goto("/workspace?view=inbox");
 await expect(page.getByText(/pending · HR director/)).toBeVisible({timeout:13500});
 expect(reads).toBe(1);
});
