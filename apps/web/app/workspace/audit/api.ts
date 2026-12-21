import type { components, paths } from "@doxa/api-client";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import createClient from "openapi-fetch";
import { cookieName } from "../../session";
import { roles } from "../../roles";

export type AuditEvent = components["schemas"]["AuditEvent"];

export async function auditApi() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) redirect("/?error=expired");
  return createClient<paths>({
    baseUrl: "http://127.0.0.1:8080",
    cache: "no-store",
    headers: { Authorization: "Bearer " + token },
  });
}

/** Resolves to the data or the failing HTTP status. 503 covers an unreachable API. */
export async function read<T>(
  request: Promise<{ data?: T; response: Response }>,
): Promise<{ data: T } | { status: number }> {
  let result;
  try {
    result = await request;
  } catch {
    return { status: 503 };
  }
  if (result.response.status === 401) redirect("/?error=expired");
  return result.data === undefined
    ? { status: result.response.status }
    : { data: result.data };
}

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
