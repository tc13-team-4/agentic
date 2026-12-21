"use server";
import { z } from "zod";
import { auditApi, read } from "./api";
import type { AuditEvent, Campaign } from "./format";

const querySchema = z
  .object({
    campaign: z.uuid(),
    /** With view "campaign", the period only labels events outside it. */
    from: z.iso.date().nullish(),
    to: z.iso.date().nullish(),
    view: z.enum(["campaign", "decisions"]),
  })
  .refine(({ from, to }) => !from === !to && (from ?? "") <= (to ?? ""))
  .refine(({ from, view }) => from || view === "campaign");
export type HistoryQuery = z.infer<typeof querySchema>;
export type History = {
  query: HistoryQuery;
  campaign: Campaign;
  /** Oldest first. */
  events: AuditEvent[];
};

/**
 * Reads every page, then checks access once more. If a grant ends partway, the
 * whole read fails and the events already read are dropped.
 */
export async function loadHistory(
  input: unknown,
): Promise<{ data: History } | { status: number }> {
  const parsed = querySchema.safeParse(input);
  if (!parsed.success) return { status: 400 };
  const query = parsed.data;
  const api = await auditApi();
  const range =
    query.view === "decisions"
      ? { from: query.from ?? undefined, to: query.to ?? undefined }
      : {};
  const events: AuditEvent[] = [];
  let before: number | undefined;
  do {
    const page = await read(
      api.GET("/v1/audit/events", {
        params: { query: { campaign: query.campaign, ...range, before } },
      }),
    );
    if (!("data" in page)) return page;
    events.push(...page.data.events);
    before = page.data.next ?? undefined;
  } while (before !== undefined);
  const campaign = await read(
    api.GET("/v1/audit/campaigns/{id}", {
      params: { path: { id: query.campaign } },
    }),
  );
  if (!("data" in campaign)) return campaign;
  return { data: { query, campaign: campaign.data, events: events.reverse() } };
}
