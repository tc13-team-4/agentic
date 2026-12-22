import { test, expect, type Page } from "@playwright/test";
import pg from "pg";

// Records come from supabase/seed-audit.sql. Tests in this file share one worker,
// so the revocation test cannot affect the others.
const base = process.env.API_URL ?? "http://127.0.0.1:8080";
const campaign = "0a0d1700-0000-4000-8000-000000000001";
const restricted = "0a0d1700-0000-4000-8000-000000000002";

async function signIn(page: Page, role: string) {
  await page.goto("/");
  await page.getByRole("button", { name: role }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  const cookies = await page.context().cookies();
  const token = cookies.find(({ name }) => name === "doxa-session")!.value;
  return { Authorization: "Bearer " + token };
}

const oran = "0a0d1700-0000-4000-8000-000000000004";
const june = "from=2026-06-01&to=2026-06-30";

const history = (page: Page) =>
  page.getByRole("list", { name: "Campaign history" }).getByRole("listitem");

const events = (page: Page) =>
  page.getByRole("list", { name: "Recorded events" }).getByRole("listitem");

test("HR filters recorded events and opens their historical sources", async ({
  page,
}) => {
  await signIn(page, "HR director");
  await page.getByRole("link", { name: "Audit timeline" }).click();
  await expect(events(page)).not.toHaveCount(0);
  await expect(page.getByText("Finance Controller")).toHaveCount(0);
  await page.getByLabel("Campaign").selectOption(campaign);
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(events(page)).toHaveCount(10);
  await expect(
    events(page).filter({ hasText: "Staffing request submitted" }),
  ).toContainText("Profile not yet created");
  const declined = events(page).filter({ hasText: "Application declined" });
  await expect(declined).toContainText("Author not recorded");
  await expect(declined).toContainText("Job profile: Not recorded");
  await expect(declined).toContainText("No reason recorded");

  await page.getByLabel("Author").selectOption({ label: "Samira" });
  await page
    .getByLabel("Event", { exact: true })
    .selectOption("profile.approved");
  await page.getByLabel("Record", { exact: true }).fill("data analyst");
  await page.getByLabel("From", { exact: true }).fill("2026-07-02");
  await page.getByLabel("To", { exact: true }).fill("2026-07-02");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(events(page)).toHaveCount(1);
  await expect(events(page)).toContainText("Job profile: V2");
  await expect(page.getByLabel("Author")).toHaveValue(/.+/);

  await page.getByRole("link", { name: "Profile approved" }).click();
  await expect(page.getByRole("definition").first()).toContainText(
    "2 Jul 2026",
  );
  await expect(page.getByText("SQL is now trainable")).toBeVisible();
  // The source of V2 is the original V1 approval, never the current profile.
  await page.getByRole("link", { name: /^Profile approved, 28 May/ }).click();
  await expect(page.getByText("V1", { exact: true })).toBeVisible();
  await expect(page.getByText("V2", { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: /^Staffing request approved/ }).click();
  await expect(page.getByText("Profile not yet created")).toBeVisible();
  await page.getByRole("link", { name: "All events for this record" }).click();
  await expect(events(page)).toHaveCount(2);

  await page.getByLabel("From", { exact: true }).fill("2027-01-01");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(
    page.getByRole("heading", { name: "No matching events" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Clear" }).click();
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("");
  await expect(events(page)).not.toHaveCount(0);
});

test("HR reconstructs the campaign active in June from every page", async ({
  page,
}) => {
  const headers = await signIn(page, "HR director");
  await page.goto(`/workspace/audit?campaign=${campaign}&${june}`);
  await page.getByRole("link", { name: "Open campaign history" }).click();
  await expect(history(page)).toHaveCount(10);
  await expect(
    page.getByText("Data Analyst (DA-2026-06), Algiers"),
  ).toBeVisible();
  await expect(
    page.getByText("Author not recorded for 1", { exact: false }).first(),
  ).toBeVisible();
  // Oldest first, with every event outside June labelled.
  await expect(history(page).first()).toContainText("11 May 2026");
  await expect(history(page).first()).toContainText("Profile not yet created");
  await expect(history(page).last()).toContainText("Outcome recorded");
  await expect(
    history(page).filter({ hasText: "Outside June 2026" }),
  ).toHaveCount(5);
  const replaced = history(page).filter({ hasText: "Superseded" });
  await expect(replaced).toHaveCount(1);
  await expect(replaced).toContainText("Job profile: V1");
  await replaced.getByRole("link", { name: "Profile approved" }).click();
  await expect(page.getByText("V1", { exact: true })).toBeVisible();
  await expect(page.getByText("V2", { exact: true })).toHaveCount(0);
  await page.goBack();

  await page.getByRole("link", { name: "Only decisions in June 2026" }).click();
  await expect(history(page)).toHaveCount(3);
  await expect(page.getByText("None recorded in June 2026")).toBeVisible();
  await expect(page.getByText("2 other events in June 2026")).toBeVisible();
  await expect(page.getByText("Outside June 2026")).toHaveCount(0);

  // Compare a history longer than one page with the authorized log.
  const ids: number[] = [];
  for (let before = ""; before !== "null";) {
    const url = `${base}/v1/audit/events?campaign=${oran}`;
    const response = await page.request.get(
      url + (before && "&before=" + before),
      { headers },
    );
    const body = await response.json();
    ids.unshift(...body.events.map(({ id }: { id: number }) => id).reverse());
    before = String(body.next);
  }
  expect(ids.length).toBeGreaterThan(50);
  await page.goto("/workspace/audit/campaigns/" + oran);
  await expect(history(page)).toHaveCount(ids.length);
  const links = await history(page)
    .getByRole("heading")
    .getByRole("link")
    .evaluateAll((all) => all.map((link) => link.getAttribute("href")));
  expect(links).toEqual(ids.map((id) => "/workspace/audit/" + id));
});

test("the audit timeline denies edits, other campaigns and other roles", async ({
  page,
}) => {
  const hr = await signIn(page, "HR director");
  const url = base + "/v1/audit/events";
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const edit = await page.request.fetch(url + "/-2", { method, headers: hr });
    expect(edit.status()).toBe(405);
  }
  const other = await page.request.get(`${url}?campaign=${restricted}`, {
    headers: hr,
  });
  expect(other.status()).toBe(403);
  expect((await page.request.get(url + "/-11", { headers: hr })).status()).toBe(
    404,
  );
  const found = await page.request.get(
    base + "/v1/audit/campaigns?search=account+manager",
    { headers: hr },
  );
  expect(await found.text()).not.toContain("Constantine");
  // Other specs launch "Account Manager" campaigns too, so count the seeded ones.
  const seeded = ((await found.json()) as { id: string }[]).filter(({ id }) =>
    id.startsWith("0a0d1700-"),
  );
  expect(seeded).toHaveLength(2);
  for (const path of [restricted, "0a0d1700-0000-4000-8000-000000000099"]) {
    await page.goto("/workspace/audit/campaigns/" + path);
    await expect(
      page.getByRole("heading", { name: "No access to this audit log" }),
    ).toBeVisible();
  }
  await page.goto("/workspace/audit/-11");
  await expect(
    page.getByRole("heading", { name: "Event not available" }),
  ).toBeVisible();
  await expect(page.getByText("Finance Controller")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();

  const recruiter = await signIn(page, "Recruiter");
  await expect(page.getByRole("link", { name: "Audit timeline" })).toHaveCount(
    0,
  );
  expect((await page.request.get(url, { headers: recruiter })).status()).toBe(
    403,
  );
  await page.goto("/workspace/audit");
  await expect(
    page.getByRole("heading", { name: "No access to this audit log" }),
  ).toBeVisible();
  await expect(events(page)).toHaveCount(0);
  await page.goto("/workspace/audit/campaigns/" + campaign);
  await expect(
    page.getByRole("heading", { name: "No access to this audit log" }),
  ).toBeVisible();
  await expect(page.getByText("Data Analyst")).toHaveCount(0);
});

test("revoking access hides a campaign on the next read", async ({ page }) => {
  await signIn(page, "HR director");
  await page.goto("/workspace/audit/-4");
  await expect(page.getByText("Application DA-017")).toBeVisible();
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const { rows } = await db.query(
    `update doxa.audit_access g set revoked_at = now() from auth.users u
    where u.id = g.account_id and u.email = 'hr@demo.doxa.test'
      and g.campaign_id = $1 and g.revoked_at is null returning g.id`,
    [campaign],
  );
  try {
    expect(rows).toHaveLength(1);
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Event not available" }),
    ).toBeVisible();
    await expect(page.getByText("Application DA-017")).toHaveCount(0);
    for (const path of ["?campaign=", "/campaigns/"]) {
      await page.goto("/workspace/audit" + path + campaign);
      await expect(
        page.getByRole("heading", { name: "No access to this audit log" }),
      ).toBeVisible();
      await expect(page.getByText("DA-2026-06")).toHaveCount(0);
    }
    await page.goto("/workspace/audit");
    await expect(
      events(page).filter({ hasText: "No campaign yet" }),
    ).not.toHaveCount(0);
    await expect(events(page).filter({ hasText: "Data Analyst" })).toHaveCount(
      0,
    );
  } finally {
    await db.query(
      "update doxa.audit_access set revoked_at = null where id = any($1)",
      [rows.map(({ id }) => id)],
    );
    await db.end();
  }
});

test("the timeline stays usable on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await signIn(page, "HR director");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: "Audit timeline" })
    .click();
  await expect(events(page)).not.toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.goto(`/workspace/audit/campaigns/${campaign}?${june}`);
  await expect(history(page)).toHaveCount(10);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});

// The assistant and the audit timeline open the same read-only history.
async function openAssistant(page: Page, role: string) {
  await signIn(page, role);
  await page.getByRole("button", { name: "Assistant", exact: true }).click();
}
async function ask(page: Page, text: string) {
  await page.getByLabel("Message the assistant").fill(text);
  await page.getByRole("button", { name: "Send message" }).click();
}
const panel = (page: Page) =>
  page.getByRole("dialog", { name: "Workspace assistant" });
const entries = (page: Page) =>
  panel(page)
    .getByRole("list", { name: "Campaign history" })
    .last()
    .getByRole("listitem");

test("HR reconstructs a past recruitment by chat until access ends", async ({
  page,
}) => {
  await openAssistant(page, "HR director");
  await ask(
    page,
    "Comment s’est déroulé le recrutement de l’analyste de données en juin ?",
  );
  await expect(entries(page)).toHaveCount(10);
  await expect(entries(page).first()).toContainText("Outside June 2026");

  await ask(page, "How did the Account Manager recruitment go in June?");
  const choices = panel(page).getByRole("list", { name: "Choices" });
  await expect(choices.getByRole("button")).toHaveCount(2);
  await expect(panel(page).getByText("Constantine")).toHaveCount(0);
  await choices.getByRole("button", { name: /AM-2025-06/ }).click();
  await expect(entries(page)).toHaveCount(64);

  await ask(page, "Which decisions were made in June for the Data Analyst?");
  await expect(entries(page)).toHaveCount(3);

  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const { rows } = await db.query(
    `update doxa.audit_access g set revoked_at = now() from auth.users u
    where u.id = g.account_id and u.email = 'hr@demo.doxa.test'
      and g.campaign_id = $1
      and g.revoked_at is null returning g.id`,
    [campaign],
  );
  try {
    expect(rows).toHaveLength(1);
    // Reopening the panel reads old answers again.
    await page.getByRole("button", { name: "Close assistant" }).click();
    await page.getByRole("button", { name: "Assistant", exact: true }).click();
    await expect(
      panel(page).getByRole("heading", { name: "No access to this audit log" }),
    ).toHaveCount(2);
    await expect(panel(page).getByText("DA-2026-06")).toHaveCount(0);
    await ask(page, "How did the Data Analyst recruitment go in June?");
    await expect(
      panel(page).getByText("No audit log you can read matches"),
    ).toBeVisible();
  } finally {
    await db.query(
      "update doxa.audit_access set revoked_at = null where id = any($1)",
      [rows.map(({ id }) => id)],
    );
    await db.end();
  }
});

test("a manager gets no audit facts by chat", async ({ page }) => {
  await openAssistant(page, "Department manager");
  await ask(page, "How did the Data Analyst recruitment go in June?");
  await expect(panel(page).getByText(/DA-2026-06|Algiers/)).toHaveCount(0);
  await expect(panel(page).getByText("Working on it…")).toHaveCount(0);
  await expect(entries(page)).toHaveCount(0);
});
