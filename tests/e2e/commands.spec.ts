import { expect, test } from "@playwright/test";

test("signed-in staff find permitted actions by keyboard and denied ones stay closed", async ({
  page,
}) => {
  test.skip(!!process.env.PREVIEW_ONLY, "Requires seeded accounts");
  for (const [role, title, count] of [
    ["Department manager", "My requests", 3],
    ["HR director", "Approval center", 3],
  ] as const) {
    await page.goto("/");
    await page.getByRole("button", { name: role }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("ControlOrMeta+k");
    // Record shortcuts depend on the seeded workflow; destinations do not.
    await expect(
      page
        .getByRole("dialog", { name: "Find an action" })
        .getByRole("option")
        .filter({ hasNotText: ": " }),
    ).toHaveCount(count);
    await expect(page.getByRole("option", { name: /Inbox/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/workspace?view=new-request");
    await expect(
      page.getByRole("heading", {
        name:
          role === "Department manager"
            ? "New staffing request"
            : "Page unavailable",
      }),
    ).toBeVisible();
    await page.goto("/workspace");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByLabel("Email address")).toBeVisible();
  }
});

test("an unavailable review link never opens another request", async ({
  page,
}) => {
  test.skip(!!process.env.PREVIEW_ONLY, "Requires seeded accounts");
  await page.goto("/");
  await page.getByRole("button", { name: "HR director" }).click();
  await expect(
    page.getByRole("heading", { name: "Approval center" }),
  ).toBeVisible();
  await page.goto("/workspace?request=" + crypto.randomUUID());
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "not available",
  );
  await page.getByRole("link", { name: "Back to requests" }).click();
  await expect(
    page.getByRole("heading", { name: "Approval center" }),
  ).toBeVisible();
});

test("a manager can cancel leaving unfinished work for the inbox", async ({
  page,
}) => {
  test.skip(!!process.env.PREVIEW_ONLY, "Requires seeded accounts");
  await page.goto("/");
  await page.getByRole("button", { name: "Department manager" }).click();
  await page.getByRole("button", { name: "New request", exact: true }).click();
  await page.getByLabel("Job title").fill("Sales lead");
  await page.keyboard.press("ControlOrMeta+k");
  const prompt = page.waitForEvent("dialog").then(async (dialog) => {
    const type = dialog.type();
    await dialog.dismiss();
    return type;
  });
  await page.getByRole("option", { name: /Inbox/ }).click();
  expect(await prompt).toBe("beforeunload");
  await expect(page.getByLabel("Job title")).toHaveValue("Sales lead");
});
