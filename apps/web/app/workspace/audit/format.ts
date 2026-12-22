import type { components } from "@doxa/api-client";
import { roles } from "../../roles";

export type AuditEvent = components["schemas"]["AuditEvent"];
export type Campaign = components["schemas"]["CampaignActivity"];

export const failures: Record<number, [string, string]> = {
  400: ["Check the filters", "One of the filter values is not valid."],
  403: [
    "No access to this audit log",
    "HR needs an active grant to read a campaign’s history. Your access may have been revoked.",
  ],
  404: [
    "Event not available",
    "It does not exist, or you no longer have access to its campaign.",
  ],
  503: ["Audit timeline unavailable", "Refresh to try again shortly."],
};

/** staffing_request.approved becomes "Staffing request approved". */
export function phrase(code: string) {
  const text = code.replace(/[._]/g, " ");
  return text[0].toUpperCase() + text.slice(1);
}

const clock = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Africa/Algiers",
});
export const when = (event: AuditEvent) =>
  clock.format(new Date(event.occurred_at));

const day = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "long",
  timeZone: "UTC",
});
const wholeMonth = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** "June 2026" for a whole month, otherwise the first and last day. */
export function period(from: string, to: string) {
  const [first, last] = [new Date(from), new Date(to)];
  const next = new Date(last.getTime() + 86_400_000);
  return from.endsWith("-01") &&
    next.getUTCDate() === 1 &&
    from.slice(0, 7) === to.slice(0, 7)
    ? wholeMonth.format(first)
    : day.formatRange(first, last);
}

export function author(event: AuditEvent) {
  if (!event.actor_role) return "Author not recorded";
  return `${event.actor_name ?? "Name not recorded"}, ${roles[event.actor_role].label}`;
}

export function profile(event: AuditEvent) {
  return {
    versioned: "V" + event.profile_version,
    not_created: "Profile not yet created",
    not_applicable: "Not applicable",
    not_recorded: "Not recorded",
  }[event.profile];
}

export const record = (event: AuditEvent) =>
  event.resource_label ?? phrase(event.resource_type);

export function campaign(event: AuditEvent) {
  return event.campaign_id
    ? `${event.campaign_title} (${event.campaign_reference})`
    : "No campaign yet";
}
