import { test as base, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";

type Demo = {
  role: string;
  calls: number;
  status: number;
  reply: { message: string; proposals: unknown[] };
};

const test = base.extend<{ demo: Demo }>({
  demo: async ({ page, context, baseURL }, use) => {
    const demo: Demo = {
      role: "manager",
      calls: 0,
      status: 200,
      reply: {
        message: "Quel problème souhaitez-vous résoudre ?",
        proposals: [],
      },
    };
    const api = createServer((req, res) => {
      if (req.url !== "/v1/me" || req.headers.authorization !== "Bearer demo")
        return res.writeHead(401).end();
      res.end(
        JSON.stringify({
          id: "synthetic",
          display_name: "Nassim",
          department: "Sales",
          role: demo.role,
        }),
      );
    });
    const ai = createServer((req, res) => {
      if (
        req.url !== "/staffing/guide" ||
        req.headers.authorization !== "Bearer test-only"
      )
        return res.writeHead(403).end();
      demo.calls++;
      if (demo.status !== 200) return res.writeHead(demo.status).end("private");
      res.end(JSON.stringify(demo.reply));
    });
    try {
      await once(api.listen(8080, "127.0.0.1"), "listening");
      await once(ai.listen(8000, "127.0.0.1"), "listening");
      await context.addCookies([
        { name: "doxa-session", value: "demo", url: baseURL! },
      ]);
      await page.goto("/workspace");
      await use(demo);
    } finally {
      api.close();
      ai.close();
    }
  },
});

test("the connected guide checks the manager on every turn and preserves unsent edits on fallback", async ({
  page,
  demo,
}) => {
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("New request");
  await page.getByLabel("Job title").fill("Account Manager");
  await click("Ask Doxa");
  const mode = page.getByLabel("Guide mode");
  await mode.selectOption("online");
  const reply = page.getByLabel("Reply to Doxa");
  await reply.fill("Je cherche un commercial");
  await click("Help me decide");
  await expect(
    page.getByText("Quel problème souhaitez-vous résoudre ?"),
  ).toBeVisible();
  await expect(reply).toHaveValue("Je cherche un commercial");
  demo.role = "hr";
  await click("Send reply");
  await expect(page.getByText(/Check your manager access/)).toBeVisible();
  expect(demo.calls).toBe(1);
  demo.role = "manager";
  const failures = [
    [502, /Qwen is unavailable/],
    [429, /busy/],
    [504, /timed out/],
    [503, /Qwen is unavailable/],
  ] as const;
  for (const [status, reason] of failures) {
    demo.status = status;
    await mode.selectOption("online");
    await click("Send reply");
    await expect(page.getByText(reason)).toBeVisible();
    await expect(mode).toHaveValue("local");
    await expect(reply).toHaveValue("Je cherche un commercial");
    await expect(page.getByLabel("Job title")).toHaveValue("Account Manager");
    await expect(page.getByText("private")).toHaveCount(0);
  }
  await reply.fill("Two contracts need dedicated coverage.");
  await click("Send reply");
  await click("Accept");
  await expect(page.getByLabel("Hiring justification")).toHaveValue(
    "Two contracts need dedicated coverage.",
  );
  expect(demo.calls).toBe(1 + failures.length);
});

test("connected interview proposes individual skills before building a shared grid", async ({
  page,
  demo,
}) => {
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const send = async (text: string, proposals: unknown[] = []) => {
    demo.reply = {
      message: proposals.length
        ? "Do you confirm these changes?"
        : "Which role should handle those clients?",
      proposals,
    };
    await page.getByLabel("Reply to Doxa").fill(text);
    await click("Send reply");
  };
  await click("New request");
  await click("Ask Doxa");
  await page.getByLabel("Guide mode").selectOption("online");
  await send(
    "We have signed two new contracts in western Algeria. I need someone to manage those clients, but I don't really know what skills they should have or how to evaluate them.",
  );
  await expect(
    page.getByText("Which role should handle those clients?"),
  ).toBeVisible();
  await send("Sales needs two Account Managers in Oran and one in Tlemcen.", [
    { field: "jobTitle", value: "Account Manager" },
    { field: "vacancies", value: { location: "Oran", count: "2" } },
    { field: "vacancies", value: { location: "Tlemcen", count: "1" } },
  ]);
  await expect(page.getByLabel("Job title")).toHaveValue("");
  await click("Accept all");
  await expect(page.getByLabel("Job title")).toHaveValue("Account Manager");
  await page.getByLabel("Discuss a topic").selectOption("essential");
  await send("Manage renewals in French and English. We can teach CRM.", [
    { field: "responsibilities", value: "Manage renewals" },
    { field: "essential", value: "French" },
    { field: "essential", value: "English" },
    { field: "trainable", value: "CRM experience" },
  ]);
  const accept = page.getByRole("button", { name: "Accept", exact: true });
  await expect(accept).toHaveCount(4);
  await accept.first().click();
  await click("Accept all");
  await page.getByLabel("Discuss a topic").selectOption("criteria");
  await send(
    "How could I assess each language?",
    ["French", "English"].map((skill) => ({
      field: "criteria",
      value: {
        skill,
        method: "Role-play",
        criterion: "Explain renewal terms in " + skill,
        anchors: [
          "Cannot explain",
          "Needs prompting",
          "Explains key terms",
          "Handles questions",
          "Resolves objections",
        ],
      },
    })),
  );
  await click("Accept all");
  await click("End chat");
  await click("Review");
  const review = page.getByRole("region", { name: "Request summary" });
  for (const value of [
    "Sales",
    "Oran",
    "2 vacancies",
    "Tlemcen",
    "1 vacancy",
    "Trainable skillsCRM experience",
    "Explain renewal terms in French",
    "Explain renewal terms in English",
  ])
    await expect(review).toContainText(value);
  expect(demo.calls).toBe(4);
});
