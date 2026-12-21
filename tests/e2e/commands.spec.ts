import { expect, test } from "@playwright/test";

test("signed-in staff find permitted actions by keyboard and denied ones stay closed", async ({
  page,
}) => {
  test.skip(!!process.env.PREVIEW_ONLY, "Requires seeded accounts");
  for (const [role, title, count] of [
    ["Department manager", "My requests", 2],
    ["HR director", "Approval center", 2],
  ] as const) {
    await page.goto("/");
    await page.getByRole("button", { name: role }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(
      page.getByRole("dialog", { name: "Find an action" }).getByRole("option"),
    ).toHaveCount(count);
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
