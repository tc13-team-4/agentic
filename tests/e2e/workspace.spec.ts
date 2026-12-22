import { test, expect } from "@playwright/test";

const roles = [
  ["Department manager", "My requests", "Nassim"],
  ["HR director", "Approval center", "Samira"],
  ["Recruiter", "Recruitment campaigns", "Inès"],
  ["Coordinator", "Interview schedule", "Amine"],
  ["Assessor", "My assignments", "Mehdi"],
  ["Candidate", "My applications", "Sarah"],
];

for (const [role, title, name] of roles) {
  test(
    role + " signs in to their workspace and signs out",
    async ({ page }) => {
      await page.goto("/");
      await page.getByRole("button", { name: role }).click();
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await expect(
        page.getByRole("button", { name: "New request" }),
      ).toHaveCount(role === "Department manager" ? 1 : 0);
      await page.reload();
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
      await expect(
        page.getByRole("navigation").getByRole("link", { name: title }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page.getByLabel("Email address")).toBeVisible();
      await page.goto("/workspace");
      await expect(page.getByLabel("Email address")).toBeVisible();
    },
  );
}

test("manual sign-in rejects an incorrect password and opens mobile navigation after retry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto("/");
  const email = page.getByLabel("Email address");
  const password = page.getByLabel("Password");
  await email.fill("manager@demo.doxa.test");
  await password.fill("incorrect");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Check your email",
  );
  await email.fill("manager@demo.doxa.test");
  await password.fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(
    page.getByRole("dialog").getByRole("link", { name: "My requests" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
});
