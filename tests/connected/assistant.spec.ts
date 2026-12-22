import { test as base, expect, type Page } from "@playwright/test";
import { createServer, type IncomingMessage } from "node:http";
import { once } from "node:events";

const id = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const draft = {
  jobTitle: "Account Manager",
  department: "Sales",
  justification: "Two new contracts.",
  targetDate: "2099-04-01",
  vacancies: [{ location: "Oran", count: "2" }],
  responsibilities: ["Manage renewals."],
  essential: ["French"],
  preferred: [],
  trainable: ["CRM"],
  criteria: [],
};
const proposed = {
  ...draft,
  targetDate: "2099-05-02",
  vacancies: [...draft.vacancies, { location: "Tlemcen", count: "1" }],
};
const link = "https://meet.example.test/room";
const person = (n: number, name: string) => ({
  id: `44444444-4444-4444-8444-44444444444${n}`,
  name,
  booked: n,
  planned: 1,
});
/** One session with Lina, and one that nobody can take. */
const plan = {
  campaign: { id, reference: "REC-1", title: "Account Manager" },
  profile_version: 2,
  duration_minutes: 45,
  starts_on: "2099-05-03",
  ends_on: "2099-05-07",
  sessions: [
    {
      application: { id: other, source_id: "CV-9001", candidate: null },
      skill: "French",
      assessor: person(0, "Lina"),
      starts_at: "2099-05-03T08:00:00Z",
      ends_at: "2099-05-03T08:45:00Z",
      available_from: "2099-05-03T08:00:00Z",
      available_until: "2099-05-03T11:00:00Z",
      alternatives: [{ assessor: person(1, "Mehdi"), free: true }],
    },
  ],
  blocked: [
    {
      application: { id: other, source_id: "CV-9001", candidate: null },
      skill: "SQL",
      obstacle: "not_qualified",
      qualified: [],
    },
  ],
  refused: [],
  existing: 0,
  left_out: 0,
};
/** A coordinator's week with nothing to plan. */
const schedule = {
  starts_on: "2026-12-21",
  ends_on: "2026-12-27",
  counts: {
    unscheduled: 0,
    pending: 0,
    requests: 0,
    confirmed: 0,
    outstanding: 0,
  },
  assessors: [],
  unscheduled: [],
  pending: [],
  requests: [],
  confirmed: [],
  outstanding: [],
};
type Turn = { messages: { role: string; content: string }[]; choice?: string };

async function json(req: IncomingMessage) {
  let body = "";
  for await (const chunk of req) body += chunk;
  return JSON.parse(body);
}

/** Axum with one draft, following the same version and retry rules. */
class World {
  role = "manager";
  version = 1;
  content: unknown = draft;
  writes: { version: number; content: unknown; assisted?: boolean }[] = [];
  events = 0;
  /** Saves the change but loses the response, as a dropped connection would. */
  loseResponse = false;
  /** Refuses the plan, as if someone had booked one of its times. */
  stale = false;
  turns: Turn[] = [];
  status = 200;
  reply: Record<string, unknown> = {};

  record() {
    return {
      id,
      status: "draft",
      version: this.version,
      updated_at: "2026-12-20T10:00:00Z",
      content: this.content,
      submission: null,
      history: [],
      reply: null,
    };
  }
  summary() {
    const { id, status, updated_at, submission } = this.record();
    const { jobTitle, department, vacancies, targetDate } = this
      .content as typeof draft;
    return {
      id,
      status,
      updated_at,
      submission,
      job_title: jobTitle,
      department,
      vacancies,
      target_date: targetDate,
    };
  }
  answer(reply: Record<string, unknown>) {
    this.reply = { choices: [], links: [], blocks: [], ...reply };
  }
  preview(notes: string[] = []) {
    this.answer({
      message: "Review this change. Nothing is saved until you confirm.",
      blocks: [
        {
          kind: "staffing_change",
          data: {
            id,
            version: this.version,
            before: this.content,
            after: proposed,
            notes,
          },
        },
      ],
    });
  }
}

const test = base.extend<{ world: World }>({
  world: async ({ page, context, baseURL }, use) => {
    const world = new World();
    const api = createServer(async (req, res) => {
      if (req.headers.authorization !== "Bearer demo")
        return res.writeHead(401).end();
      const send = (value: unknown) => res.end(JSON.stringify(value));
      if (req.url === "/v1/me")
        return send({
          id: "synthetic",
          display_name: "Nassim",
          department: "Sales",
          role: world.role,
        });
      if (req.url === "/v1/staffing-requests") return send([world.summary()]);
      if (req.url === "/v1/interviews/schedule") return send(schedule);
      if (req.url === "/v1/me/interviews" || req.url === "/v1/me/applications")
        return send([]);
      if (req.method === "GET") return send(world.record());
      const write = await json(req);
      if (req.url === `/v1/campaigns/${id}/interviews/plan`) {
        const [session] = plan.sessions;
        const chosen = write.keep?.[0]?.assessor;
        const other = session.alternatives[0].assessor;
        return send(
          chosen === other.id
            ? { ...plan, sessions: [{ ...session, assessor: other }] }
            : plan,
        );
      }
      world.writes.push(write);
      if (req.url === `/v1/campaigns/${id}/interviews/plan/confirmation`) {
        if (world.stale) return res.writeHead(409).end();
        return send(write.sessions);
      }
      if (world.role !== "manager") return res.writeHead(403).end();
      if (write.version === world.version) {
        world.version++;
        world.content = write.content;
        if (write.assisted) world.events++;
      } else if (
        JSON.stringify(write.content) !== JSON.stringify(world.content)
      )
        return res.writeHead(409).end();
      if (world.loseResponse) {
        world.loseResponse = false;
        return res.destroy();
      }
      send(world.record());
    });
    const ai = createServer(async (req, res) => {
      if (
        req.url !== "/assistant/chat" ||
        req.headers["x-doxa-service"] !== "test-only" ||
        req.headers.authorization !== "Bearer demo"
      )
        return res.writeHead(403).end();
      world.turns.push(await json(req));
      if (world.status !== 200)
        return res.writeHead(world.status).end("private");
      res.end(JSON.stringify(world.reply));
    });
    try {
      await once(api.listen(8080, "127.0.0.1"), "listening");
      await once(ai.listen(8000, "127.0.0.1"), "listening");
      await context.addCookies([
        { name: "doxa-session", value: "demo", url: baseURL! },
      ]);
      await page.goto("/workspace");
      await use(world);
    } finally {
      for (const server of [api, ai]) {
        server.closeAllConnections();
        server.close();
      }
    }
  },
});

const click = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const panel = (page: Page) =>
  page.getByRole("dialog", { name: "Workspace assistant" });
const card = (page: Page) =>
  panel(page).getByRole("region", { name: "Change a staffing draft" });
async function ask(page: Page, text: string) {
  if (!(await panel(page).isVisible())) await click(page, "Assistant");
  await page.getByLabel("Message the assistant").fill(text);
  await click(page, "Send message");
}
const openDraft = (page: Page) =>
  page
    .getByRole("listitem")
    .getByRole("button", { name: /Draft Resume your draft$/ })
    .click();

test("a manager confirms the exact change on the card and every view shows it", async ({
  page,
  world,
}) => {
  await openDraft(page);
  await expect(page.getByLabel("Target date")).toHaveValue("2099-04-01");
  world.preview();
  await ask(page, "Move the date to 2 May 2099 and add one in Tlemcen");
  await expect(card(page)).toContainText("Account Manager, your draft");
  await expect(card(page)).toContainText(
    "Nobody. Only you can see this draft.",
  );
  const changes = card(page).getByRole("list", { name: "Changes" });
  await expect(changes.getByRole("listitem")).toHaveCount(2);
  await expect(changes).toContainText("Before: April 1, 2099");
  await expect(changes).toContainText("After: May 2, 2099");
  await expect(changes).toContainText("Tlemcen: 1");
  expect(world.writes).toHaveLength(0);

  await click(page, "Confirm and save");
  await expect(card(page)).toContainText("Change saved to your draft");
  await expect(card(page).getByRole("button")).toHaveCount(0);
  expect(world.writes).toEqual([
    { version: 1, content: proposed, assisted: true },
  ]);
  expect(world.events).toBe(1);

  // The open form shows the saved version, so its next save is not stale.
  await expect(page.getByLabel("Target date")).toHaveValue("2099-05-02");
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await page.getByLabel("Job title").fill("Account Manager West");
  await click(page, "Save draft");
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  expect(world.writes[1].version).toBe(2);
  expect(world.writes[1].assisted).toBeFalsy();
  expect(world.events).toBe(1);

  // Only messages and the outcome go back, never the card's contents.
  world.answer({ message: "It is a draft." });
  await ask(page, "What is its status?");
  await expect(panel(page)).toContainText("It is a draft.");
  const sent = JSON.stringify(world.turns.at(-1));
  expect(sent).toContain("Nothing is saved until you confirm. Change saved.");
  expect(sent).not.toContain("Two new contracts");
});

test("dismissing a preview changes nothing", async ({ page, world }) => {
  world.preview(["The evaluation grid still has a criterion for CRM."]);
  await ask(page, "Move the date");
  await expect(card(page)).toContainText("criterion for CRM");
  await expect(card(page).getByRole("button", { name: /cancel/i })).toHaveCount(
    0,
  );
  await click(page, "Dismiss preview");
  await expect(card(page)).toContainText("Nothing was changed.");
  expect(world.writes).toHaveLength(0);
});

test("losing the manager role blocks the confirmation", async ({
  page,
  world,
}) => {
  world.preview();
  await ask(page, "Move the date");
  await expect(card(page)).toBeVisible();
  world.role = "recruiter";
  await click(page, "Confirm and save");
  await expect(panel(page).getByRole("alert")).toContainText(
    "does not have access to this action",
  );
  expect(world.version).toBe(1);
  expect(world.events).toBe(0);
  await ask(page, "Move the date");
  await expect(panel(page).getByRole("alert").last()).toContainText(
    "does not have access to the assistant",
  );
  expect(world.turns).toHaveLength(1);
});

test("a stale preview saves nothing and offers a new one", async ({
  page,
  world,
}) => {
  world.preview();
  await ask(page, "Move the date");
  await expect(card(page)).toBeVisible();
  world.version = 2;
  world.content = { ...draft, department: "Finance" };
  await click(page, "Confirm and save");
  await expect(card(page)).toContainText("Nothing was saved from this card.");
  expect(world.content).toMatchObject({ department: "Finance" });
  expect(world.events).toBe(0);
  world.preview();
  await click(page, "Preview again");
  await expect(card(page)).toHaveCount(2);
  expect(world.turns[1].choice).toBe("change:" + id);
  await card(page)
    .last()
    .getByRole("button", { name: "Confirm and save" })
    .click();
  await expect(card(page).last()).toContainText("Change saved");
  expect(world.version).toBe(3);
});

test("repeating a confirmation after a lost response saves once", async ({
  page,
  world,
}) => {
  world.preview();
  await ask(page, "Move the date");
  world.loseResponse = true;
  await click(page, "Confirm and save");
  await expect(panel(page).getByRole("alert")).toContainText(
    "Confirming again cannot save it twice.",
  );
  await click(page, "Confirm and save");
  await expect(card(page)).toContainText("Change saved");
  expect(world.writes).toHaveLength(2);
  expect([world.version, world.events]).toEqual([2, 1]);
});

test("unsaved form edits block the confirmation and are never overwritten", async ({
  page,
  world,
}) => {
  await openDraft(page);
  await page.getByLabel("Job title").fill("My unsaved title");
  world.preview();
  await ask(page, "Move the date");
  await expect(card(page)).toContainText(
    "You have unsaved edits to this draft",
  );
  await expect(
    page.getByRole("button", { name: "Confirm and save" }),
  ).toBeDisabled();
  // A link to the same draft returns to the edits instead of reloading it.
  world.answer({
    message: "It is a draft.",
    links: [{ label: "Open it", href: "/workspace?request=" + id }],
  });
  await ask(page, "Status?");
  await page.getByRole("link", { name: "My requests" }).click();
  await expect(page.getByLabel("Job title")).toHaveCount(0);
  await panel(page).getByRole("link", { name: "Open it" }).click();
  await expect(page.getByLabel("Job title")).toHaveValue("My unsaved title");
  await page.getByLabel("Job title").fill("Account Manager");
  await expect(
    page.getByRole("button", { name: "Confirm and save" }),
  ).toBeEnabled();
});

test("choices are offered once and enter the history without their label", async ({
  page,
  world,
}) => {
  world.answer({
    message: "2 requests match. Which one do you mean?",
    choices: [
      {
        label: "Account Manager",
        detail: "Sales · 10:00",
        value: "status:" + id,
      },
      {
        label: "Account Manager",
        detail: "Sales · 10:05",
        value: "status:" + other,
      },
    ],
  });
  await ask(page, "Status of the account manager request");
  await expect(
    panel(page).getByRole("button", { name: /10:05/ }),
  ).toBeEnabled();
  world.answer({ message: "It is a draft." });
  await panel(page).getByRole("button", { name: /10:05/ }).click();
  await expect(panel(page)).toContainText("It is a draft.");
  await expect(
    panel(page).getByRole("button", { name: /10:05/ }),
  ).toBeDisabled();
  expect(world.turns[1].choice).toBe("status:" + other);
  expect(JSON.stringify(world.turns[1])).not.toContain("10:05");
});

test("a failed answer keeps the message, and only one assistant is open", async ({
  page,
  world,
}) => {
  world.status = 503;
  await ask(page, "Status of my requests");
  await expect(panel(page).getByRole("alert")).toContainText("unavailable");
  await expect(page.getByLabel("Message the assistant")).toHaveValue(
    "Status of my requests",
  );
  await expect(page.getByText("private")).toHaveCount(0);

  await openDraft(page);
  await click(page, "Ask Doxa");
  await expect(panel(page)).toBeHidden();
  const guide = page.getByRole("dialog", { name: "Doxa assistant" });
  await expect(guide).toBeVisible();
  await click(page, "Assistant");
  await expect(guide).toBeHidden();
  await click(page, "Close assistant");
  await expect(guide).toBeVisible();
});

test("other roles have no assistant", async ({ page, world }) => {
  for (const role of ["recruiter", "assessor", "candidate"]) {
    world.role = role;
    await page.reload();
    await expect(page.getByText("Nassim")).toBeVisible();
    await expect(page.getByRole("button", { name: "Assistant" })).toHaveCount(
      0,
    );
  }
});

test("a coordinator changes and confirms a plan in the assistant", async ({
  page,
  world,
}) => {
  world.role = "coordinator";
  await page.reload();
  world.answer({
    message: "This is a plan for Account Manager.",
    blocks: [
      {
        kind: "interview_plan",
        data: {
          campaign: id,
          title: "Account Manager",
          duration_minutes: 45,
          starts_on: "2099-05-03",
          ends_on: "2099-05-07",
        },
      },
    ],
  });
  await ask(page, "Plan 45 minute interviews from 3 to 7 May 2099");
  const card = panel(page).getByRole("region", {
    name: "Interview plan for Account Manager",
  });
  await expect(card.getByRole("table").first()).toContainText("Lina");
  await expect(card).toContainText("No assessor has declared SQL.");
  await page.screenshot({ path: test.info().outputPath("plan-card.png") });

  await card.getByRole("button", { name: "Change CV-9001 French" }).click();
  const dialog = page.getByRole("dialog", { name: /French/ });
  await dialog.getByLabel("Assessor").selectOption({
    label: "Mehdi · 2 in this period · free at the proposed time",
  });
  await page.screenshot({ path: test.info().outputPath("plan-change.png") });
  await dialog.getByRole("button", { name: "Apply change" }).click();
  await expect(dialog).toHaveCount(0);
  await card.getByLabel("Meeting link for Mehdi").fill(link);
  // Neither the preview nor the change wrote anything.
  expect(world.writes).toHaveLength(0);

  world.stale = true;
  await card.getByRole("button", { name: "Confirm 1 interview" }).click();
  await expect(card.getByRole("alert")).toContainText(
    "Nothing was booked or sent.",
  );
  world.stale = false;
  await card.getByRole("button", { name: "Refresh plan" }).click();
  await card.getByRole("button", { name: "Confirm 1 interview" }).click();
  await expect(card).toContainText("Interviews confirmed.");
  await expect(card.getByRole("button")).toHaveCount(0);
  expect(world.writes.at(-1)).toMatchObject({
    profile_version: 2,
    assisted: true,
    sessions: [
      { application: other, assessor: person(1, "").id, location: link },
    ],
  });
});

const facts = {
  jobTitle: "Backend developer",
  department: "",
  justification: "",
  targetDate: "",
  vacancies: [{ location: "Algiers", count: "2" }],
  responsibilities: [],
  essential: [],
  preferred: [],
  trainable: [],
  uncategorized: ["Rust", "PostgreSQL"],
};
const need =
  "We need two backend developers in Algiers next month, with Rust and PostgreSQL.";
const filled = (data: object) => ({
  message: "Review these details. Nothing is saved.",
  blocks: [{ kind: "staffing_fill", data }],
});
const fillCard = (page: Page) =>
  panel(page)
    .getByRole("region", { name: "Fill in a new staffing request" })
    .last();
const add = (page: Page) =>
  fillCard(page).getByRole("button", { name: "Add to the form" });

test("stated facts fill the form as unsaved entries, and only Save draft saves them", async ({
  page,
  world,
}) => {
  world.answer(filled(facts));
  await ask(page, need);
  const changes = fillCard(page).getByRole("list", { name: "Changes" });
  await expect(changes.getByRole("listitem")).toHaveCount(2);
  await expect(changes).toContainText("Algiers: 2");
  await expect(fillCard(page)).toContainText(
    "Choose a category for Rust, PostgreSQL.",
  );
  await expect(add(page)).toBeDisabled();
  await fillCard(page).getByLabel("Rust").selectOption("essential");
  await expect(add(page)).toBeDisabled();
  await fillCard(page).getByLabel("PostgreSQL").selectOption("trainable");
  await add(page).click();

  await expect(fillCard(page)).toContainText("Nothing is saved until");
  await expect(page.getByLabel("Job title")).toHaveValue("Backend developer");
  await expect(page.getByLabel("Department")).toHaveValue("Sales");
  await expect(page.getByLabel("Location 1", { exact: true })).toHaveValue(
    "Algiers",
  );
  await expect(page.getByLabel("Vacancies 1", { exact: true })).toHaveValue(
    "2",
  );
  await expect(page.getByLabel("Target date")).toHaveValue("");
  await expect(page.getByLabel("Hiring justification")).toHaveValue("");
  await expect(
    page.getByText("Unsaved changes", { exact: true }),
  ).toBeVisible();
  expect(world.writes).toHaveLength(0);

  // A later answer completes the same request without asking again.
  world.answer(
    filled({
      ...facts,
      targetDate: "2099-04-01",
      essential: ["Rust"],
      trainable: ["PostgreSQL"],
      uncategorized: [],
    }),
  );
  await ask(page, "1 April 2099");
  await add(page).click();
  await expect(page.getByLabel("Target date")).toHaveValue("2099-04-01");
  await expect(page.getByText("Your own entries stay")).toHaveCount(0);
  await page.getByRole("button", { name: "Requirements", exact: true }).click();
  await expect(page.getByLabel("Move Rust", { exact: true })).toHaveValue(
    "essential",
  );
  await expect(page.getByLabel("Move PostgreSQL", { exact: true })).toHaveValue(
    "trainable",
  );
  await expect(page.getByLabel("Responsibility 1")).toHaveCount(0);
  expect(world.writes).toHaveLength(0);
  expect(JSON.stringify(world.turns.at(-1))).toContain("Added to the form.");

  await click(page, "Save draft");
  await expect.poll(() => world.writes.length).toBe(1);
  expect(world.writes[0].content).toMatchObject({
    jobTitle: "Backend developer",
    justification: "",
    responsibilities: [],
  });
  expect(world.writes[0].assisted).toBeFalsy();
});

test("the manager's own entries stay and each difference is a choice", async ({
  page,
  world,
}) => {
  await click(page, "New request");
  await page.getByLabel("Job title").fill("Platform engineer");
  await page.getByLabel("Location 1", { exact: true }).fill("Oran");
  world.answer(
    filled({ ...facts, uncategorized: [], targetDate: "2099-04-01" }),
  );
  await ask(page, need);
  await click(page, "Dismiss preview");
  await expect(fillCard(page)).toContainText("Nothing was changed.");
  await expect(page.getByLabel("Job title")).toHaveValue("Platform engineer");
  await expect(page.getByLabel("Target date")).toHaveValue("");

  await ask(page, need);
  await add(page).click();
  await expect(page.getByLabel("Target date")).toHaveValue("2099-04-01");
  await expect(page.getByLabel("Job title")).toHaveValue("Platform engineer");
  await expect(page.getByLabel("Location 1", { exact: true })).toHaveValue(
    "Oran",
  );
  await expect(
    page.getByText("Your own entries stay where they differ"),
  ).toContainText("Job title, Vacancies");
  await click(page, "Accept Backend developer");
  await expect(page.getByLabel("Job title")).toHaveValue("Backend developer");
  await click(page, "Dismiss Algiers × 2");
  await expect(page.getByLabel("Location 1", { exact: true })).toHaveValue(
    "Oran",
  );
  await expect(page.getByText("Your own entries stay")).toHaveCount(0);
  expect(world.writes).toHaveLength(0);
});

test("facts never replace a saved draft", async ({ page, world }) => {
  await openDraft(page);
  await page.getByLabel("Job title").fill("My unsaved title");
  world.answer(filled({ ...facts, uncategorized: [] }));
  await ask(page, need);
  await expect(fillCard(page)).toContainText("unsaved edits to a saved draft");
  await expect(add(page)).toBeDisabled();
  await expect(page.getByLabel("Job title")).toHaveValue("My unsaved title");

  await page.getByLabel("Job title").fill("Account Manager");
  await add(page).click();
  await expect(
    page.getByRole("heading", { name: "New staffing request" }),
  ).toBeVisible();
  await expect(page.getByLabel("Job title")).toHaveValue("Backend developer");
  expect(world.writes).toHaveLength(0);
  await click(page, "Save draft");
  await expect.poll(() => world.writes.length).toBe(1);
  // Version 0 creates a request, so the open draft is not the target.
  expect(world.writes[0].version).toBe(0);
});

test("on a phone the form is visible once it is filled", async ({
  page,
  world,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  world.answer(filled({ ...facts, uncategorized: [] }));
  await ask(page, need);
  await add(page).click();
  await expect(panel(page)).toBeHidden();
  await expect(page.getByLabel("Job title")).toHaveValue("Backend developer");
});
