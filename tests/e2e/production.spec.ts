import { test, expect } from "@playwright/test";

test("demo access is disabled outside demo mode", async ({ page }) => {
  test.skip(!process.env.NON_DEMO_URL, "Requires a separate non-demo server");
  const preview = await page.request.get(
    new URL("/preview", process.env.NON_DEMO_URL!).href,
  );
  expect(preview.status()).toBe(404);
  await page.goto(process.env.NON_DEMO_URL!);
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByText("Demo accounts")).toHaveCount(0);
  await page.getByLabel("Email address").fill("x@example.test");
  await page.getByLabel("Password").fill("invalid");
  await page.locator("form").evaluate((form) => {
    const role = document.createElement("input");
    role.type = "hidden";
    role.name = "demo";
    role.value = "manager";
    form.append(role);
  });
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Check your email",
  );

  await page.getByLabel("Email address").fill("candidate@demo.doxa.test");
  await page.getByLabel("Password").fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "My applications" }),
  ).toBeVisible();
});
