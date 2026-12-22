import { test as base, expect, type Page } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";

type Item = {
  request_id: string;
  job_title: string;
  department: string;
  revision: number;
  action: "review" | "clarify" | "posting" | "rubric";
};
type Account = {
  role: string;
  department: string | null;
  status: number;
  /** What Axum returns to this token: already filtered by role, scope and state. */
  inbox: Item[];
  drafts: { id: string; job_title: string; department: string }[];
  recordStatus: number;
  /** Records the token may still open. */
  readable: string[];
};

const ids = {
  review: "00000000-0000-4000-8000-000000000001",
  clarify: "00000000-0000-4000-8000-000000000002",
  posting: "00000000-0000-4000-8000-000000000003",
  draft: "00000000-0000-4000-8000-000000000004",
};
const item = (
  action: Item["action"],
  job_title: string,
  request_id = ids[action as keyof typeof ids],
): Item => ({
  request_id,
  job_title,
  department: "Sales",
  revision: 1,
  action,
});

const test = base.extend<{ account: Account }>({
  account: async ({ context, baseURL }, use) => {
    const account: Account = {
      role: "manager",
      department: "Sales",
      status: 200,
      inbox: [],
      drafts: [],
      recordStatus: 200,
      readable: [],
    };
    const api = createServer((req, res) => {
      if (req.headers.authorization !== "Bearer demo")
        return res.writeHead(401).end();
      if (account.status !== 200) return res.writeHead(account.status).end();
      const url = req.url ?? "";
      if (url === "/v1/inbox" || url === "/v1/staffing-requests") {
        if (account.recordStatus !== 200)
          return res.writeHead(account.recordStatus).end();
        return res.end(
          JSON.stringify(
            url === "/v1/inbox"
              ? { viewer: "synthetic", items: account.inbox }
              : account.drafts.map((draft) => ({
                  ...draft,
                  status: "draft",
                  vacancies: [],
                  target_date: "",
                  updated_at: new Date().toISOString(),
                })),
          ),
        );
      }
      // A record that left this account's scope or state is not found.
      if (url.startsWith("/v1/staffing-requests/")) {
        const id = url.split("/")[3];
        return res.writeHead(account.readable.includes(id) ? 503 : 404).end();
      }
      if (url !== "/v1/me") return res.writeHead(404).end();
      res.end(
        JSON.stringify({
          id: "synthetic",
          display_name: "Nassim",
          department: account.department,
          role: account.role,
        }),
      );
    });
    try {
      await once(api.listen(8080, "127.0.0.1"), "listening");
      await context.addCookies([
        { name: "doxa-session", value: "demo", url: baseURL! },
      ]);
      await use(account);
    } finally {
      api.close();
    }
  },
});

// The app follows the browser's platform, as Playwright's shortcut does.
const shortcut = "ControlOrMeta+k";
const palette = (page: Page) =>
  page.getByRole("dialog", { name: "Find an action" });
const search = (page: Page) =>
  page.getByRole("combobox", { name: "Search actions" });
const trigger = (page: Page) =>
  page.getByRole("button", { name: "Find an action" });
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true });

async function openWorkspace(page: Page) {
  await page.goto("/workspace");
  await expect(trigger(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
}

test("a manager reaches the request form by keyboard alone and keeps unsaved entries", async ({
  page,
  account,
}) => {
  expect(account.role).toBe("manager");
  await openWorkspace(page);
  await page.keyboard.press(shortcut);
  await expect(search(page)).toBeFocused();
  const options = palette(page).getByRole("option");
  await expect(options).toHaveCount(3);
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(options.last()).toHaveAttribute("aria-selected", "true");
  await expect(search(page)).toHaveAttribute(
    "aria-activedescendant",
    (await options.last().getAttribute("id"))!,
  );
  await page.keyboard.press("ArrowDown");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
  await expect(heading(page, "New staffing request")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Hiring need" }),
  ).toBeFocused();

  const title = page.getByLabel("Job title");
  await title.fill("Account Mana");
  await title.press("k");
  await expect(palette(page)).toHaveCount(0);
  await title.press(shortcut);
  await expect(search(page)).toBeFocused();
  await page.keyboard.type("my req");
  await expect(options).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(heading(page, "My requests")).toBeFocused();
  await expect(
    page.getByText("Account Manak has unsaved changes."),
  ).toBeVisible();

  await page.keyboard.press(shortcut);
  await page.keyboard.type("STAFFING");
  await expect(options).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(title).toHaveValue("Account Manak");
});

test("Escape returns focus, Tab stays inside and an unknown search has an empty state", async ({
  page,
  account,
}) => {
  account.role = "hr";
  await openWorkspace(page);
  await trigger(page).focus();
  await page.keyboard.press("Enter");
  await expect(search(page)).toBeFocused();
  await expect(palette(page).getByRole("status")).toHaveText("3 actions");
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(
        () =>
          document.activeElement === document.body ||
          !!document.activeElement?.closest(".command-palette"),
      ),
    ).toBe(true);
  }
  await search(page).fill("zzz");
  await expect(palette(page).getByRole("status")).toHaveText(
    "No actions match “zzz”.",
  );
  await expect(search(page)).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Enter");
  await expect(palette(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette(page)).toHaveCount(0);
  await expect(trigger(page)).toBeFocused();
});

test("each role is offered only its own destinations and the browser receives no others", async ({
  page,
  account,
}) => {
  const bodies: Promise<string>[] = [];
  page.on("response", (response) => {
    if (/script|document|fetch/.test(response.request().resourceType()))
      bodies.push(response.text().catch(() => ""));
  });
  for (const [role, title, ...others] of [
    ["hr", "Approval center", "Audit timelineSee who did what, when and why"],
    ["recruiter", "Recruitment campaigns"],
    ["coordinator", "Interview schedule"],
    ["assessor", "My assignments"],
  ]) {
    account.role = role;
    await openWorkspace(page);
    await page.keyboard.press(shortcut);
    await expect(palette(page).getByRole("option")).toHaveText([
      title + "Go to your workspace",
      "InboxView pending actions",
      ...others,
    ]);
  }
  const received = (await Promise.all(bodies)).join("\n");
  expect(received).toContain("Go to your workspace");
  expect(received).not.toContain("Start a request or continue");
});

test("a manager without a department is neither offered nor given the request form", async ({
  page,
  account,
}) => {
  account.department = null;
  await openWorkspace(page);
  await page.keyboard.press(shortcut);
  await expect(palette(page).getByRole("option")).toHaveCount(2);
  await page.goto("/workspace?view=new-request");
  await expect(heading(page, "Page unavailable")).toBeVisible();
});

test("access lost while the palette is open is denied on arrival without naming the page", async ({
  page,
  account,
}) => {
  await openWorkspace(page);
  await page.keyboard.press(shortcut);
  await page.keyboard.type("staffing");
  await expect(palette(page).getByRole("option")).toHaveCount(1);
  account.role = "hr";
  await page.keyboard.press("Enter");
  await expect(heading(page, "Page unavailable")).toBeVisible();
  await expect(page.getByText(/staffing request/i)).toHaveCount(0);
  await page.getByRole("link", { name: "Go to your workspace" }).click();
  await expect(heading(page, "Approval center")).toBeVisible();
});

test("candidates have no palette and restricted or unknown addresses look the same", async ({
  page,
  account,
}) => {
  account.role = "candidate";
  await page.goto("/workspace");
  await expect(heading(page, "My applications")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(trigger(page)).toHaveCount(0);
  await page.keyboard.press(shortcut);
  await expect(palette(page)).toHaveCount(0);
  const text = [];
  for (const view of ["new-request", "unknown", "inbox"]) {
    await page.goto("/workspace?view=" + view);
    await expect(heading(page, "Page unavailable")).toBeVisible();
    text.push(await page.getByRole("main").innerText());
  }
  expect(text[0]).toBe(text[1]);
});

test("a failed load can be retried and an expired session is explained", async ({
  page,
  account,
}) => {
  await openWorkspace(page);
  account.status = 503;
  await page.keyboard.press(shortcut);
  const alert = palette(page).getByRole("alert");
  await expect(alert).toHaveText("Actions could not be loaded. Try again.");
  await expect(palette(page).getByRole("option")).toHaveCount(0);
  account.status = 200;
  await palette(page).getByRole("button", { name: "Try again" }).press("Enter");
  await expect(palette(page).getByRole("option")).toHaveCount(3);
  await expect(search(page)).toBeFocused();
  // Reopening at once must work, before the closed dialog has reported back.
  await page.keyboard.press("Escape");
  account.status = 401;
  await page.keyboard.press(shortcut);
  await expect(alert).toHaveText("Your session expired. Sign in again.");
});

test("the shortcut cannot bypass an open modal and the palette fits a phone", async ({
  page,
  account,
}) => {
  account.role = "recruiter";
  await page.setViewportSize({ width: 375, height: 760 });
  await openWorkspace(page);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.keyboard.press(shortcut);
  await expect(palette(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await trigger(page).click();
  await expect(palette(page).getByRole("option")).toHaveCount(2);
  const box = (await palette(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  await palette(page).getByRole("button", { name: "Close" }).click();
  await expect(trigger(page)).toBeFocused();
});

const records = {
  manager: [
    item("clarify", "Field Sales Lead"),
    item("rubric", "Inside Sales Rep", ids.posting),
  ],
  hr: [item("review", "Regional Director")],
  recruiter: [item("posting", "Inside Sales Rep")],
};

test("each role is offered only the records waiting for it, and only by name", async ({
  page,
  account,
}) => {
  const bodies: Promise<string>[] = [];
  page.on("response", (response) => {
    if (/script|document|fetch/.test(response.request().resourceType()))
      bodies.push(response.text().catch(() => ""));
  });
  const expected = {
    manager: [
      "Reply to HR: Field Sales LeadSales",
      "Finalize rubric: Inside Sales RepSales",
      "Continue draft: Untitled requestStaffing request",
    ],
    hr: ["Review request: Regional DirectorSales"],
    recruiter: ["Prepare posting: Inside Sales RepSales"],
    coordinator: [],
  };
  for (const [role, titles] of Object.entries(expected)) {
    account.role = role;
    account.inbox = records[role as keyof typeof records] ?? [];
    account.drafts =
      role === "manager"
        ? [{ id: ids.draft, job_title: " ", department: "" }]
        : [];
    await openWorkspace(page);
    await page.keyboard.press(shortcut);
    const options = palette(page).getByRole("option");
    await expect(options.filter({ hasText: ": " })).toHaveText(titles);
    await expect(palette(page).getByRole("status")).not.toContainText(
      "could not be loaded",
    );
    await page.keyboard.press("Escape");
  }
  const received = (await Promise.all(bodies)).join("\n");
  expect(received).toContain("Review request: Regional Director");
  // Titles reach the browser only as the server built them for that account.
  expect(received).not.toContain("Review request: Field Sales Lead");
  expect(received).not.toContain("Prepare posting: Regional Director");
});

test("a record chosen by keyboard after it changed state opens the unavailable page without its title", async ({
  page,
  account,
}) => {
  account.role = "hr";
  account.inbox = records.hr;
  await openWorkspace(page);
  await page.keyboard.press(shortcut);
  await page.keyboard.type("review regional");
  const options = palette(page).getByRole("option");
  await expect(options).toHaveText(["Review request: Regional DirectorSales"]);
  // HR decided it in another tab, so it is no longer readable as pending work.
  account.inbox = [];
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/request=/);
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "not available",
  );
  await expect(page.getByText("Regional Director")).toHaveCount(0);
  await page.keyboard.press(shortcut);
  await expect(palette(page).getByRole("status")).toHaveText("3 actions");
});

test("a posting out of scope is denied on arrival and the inbox failing keeps the destinations", async ({
  page,
  account,
}) => {
  account.role = "recruiter";
  account.inbox = records.recruiter;
  await openWorkspace(page);
  await page.keyboard.press(shortcut);
  await page.keyboard.type("prepare");
  await expect(palette(page).getByRole("option")).toHaveText([
    "Prepare posting: Inside Sales RepSales",
  ]);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Preparation unavailable" }),
  ).toBeVisible();
  await expect(page.getByText("Inside Sales Rep")).toHaveCount(0);

  account.recordStatus = 503;
  await page.keyboard.press(shortcut);
  await expect(palette(page).getByRole("option")).toHaveText([
    "Recruitment campaignsGo to your workspace",
    "InboxView pending actions",
  ]);
  await expect(palette(page).getByRole("status")).toHaveText(
    "2 actions. Your records could not be loaded.",
  );
  await expect(palette(page).getByRole("alert")).toHaveCount(0);
});

test("a record shortcut cannot skip the warning about unsaved work", async ({
  page,
  account,
}) => {
  account.inbox = records.manager;
  await page.goto("/workspace?view=new-request");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Job title").fill("Sales lead");
  await page.keyboard.press(shortcut);
  await page.keyboard.type("reply");
  await expect(palette(page).getByRole("option")).toHaveText([
    "Reply to HR: Field Sales LeadSales",
  ]);
  const prompt = page.waitForEvent("dialog").then(async (dialog) => {
    const type = dialog.type();
    await dialog.dismiss();
    return type;
  });
  await page.keyboard.press("Enter");
  expect(await prompt).toBe("beforeunload");
  await expect(page).toHaveURL(/view=new-request/);
  await expect(page.getByLabel("Job title")).toHaveValue("Sales lead");
});
