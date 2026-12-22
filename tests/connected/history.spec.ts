import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";

const id = "0a0d1700-0000-4000-8000-000000000001";

const event = (event: number) => ({
  id: event,
  occurred_at: "2026-06-09T10:20:00Z",
  actor_id: null,
  actor_name: null,
  actor_role: null,
  campaign_id: id,
  campaign_reference: "DA-2026-06",
  campaign_title: "Data Analyst",
  category: "decision",
  action: "application.shortlisted",
  resource_type: "application",
  resource_id: id,
  resource_label: "Private application",
  revision: null,
  profile: "not_recorded",
  profile_version: null,
  reason: null,
  source_event_id: null,
  superseded_by: null,
});

/** Access ends after this many audit reads. */
for (const [allowed, name] of [
  [1, "between two pages"],
  [2, "after the last page"],
  [3, "after the answer"],
] as const) {
  test(`a history ends in no partial facts when access is revoked ${name}`, async ({
    page,
    context,
    baseURL,
  }) => {
    let reads = 0;
    const api = createServer((req, res) => {
      if (req.url === "/v1/me")
        return res.end(
          JSON.stringify({
            id: "synthetic",
            display_name: "Samira",
            department: null,
            role: "hr",
          }),
        );
      if (++reads > allowed) return res.writeHead(403).end();
      res.setHeader("content-type", "application/json");
      if (req.url!.startsWith("/v1/audit/events"))
        return res.end(
          JSON.stringify(
            req.url!.includes("before=2")
              ? { events: [event(1)], next: null }
              : { events: [event(2)], next: 2 },
          ),
        );
      res.end(
        JSON.stringify({
          id,
          reference: "DA-2026-06",
          title: "Data Analyst",
          location: null,
          first_on: "2026-06-09",
          last_on: "2026-06-09",
        }),
      );
    });
    try {
      await once(api.listen(8080, "127.0.0.1"), "listening");
      await context.addCookies([
        { name: "doxa-session", value: "demo", url: baseURL! },
      ]);
      await page.goto("/workspace/audit/campaigns/" + id);
      if (allowed === 3) {
        const items = page
          .getByRole("list", { name: "Campaign history" })
          .getByRole("listitem");
        await expect(items).toHaveCount(2);
        await expect(items.first()).toContainText("Author not recorded");
        await expect(page.getByText("location not recorded")).toBeVisible();
        await page.reload();
      }
      await expect(
        page.getByRole("heading", { name: "No access to this audit log" }),
      ).toBeVisible();
      await expect(page.getByText("Private application")).toHaveCount(0);
      await expect(page.getByText("Data Analyst")).toHaveCount(0);
    } finally {
      api.close();
    }
  });
}
