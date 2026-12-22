import type { components } from "@doxa/api-client";

const zone = "Africa/Algiers";

export const day = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: zone,
});
export const time = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: zone,
});
export const date = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: zone,
});

export const moment = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: zone,
});

export const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function slotLabel(slot: { starts_at: string; ends_at: string }) {
  const starts = new Date(slot.starts_at);
  return `${day.format(starts)}, ${time.format(starts)}–${time.format(new Date(slot.ends_at))}`;
}

export const formats = { in_person: "In person", video: "Video" } as const;

export const sessionKinds = {
  interview: "Interview",
  practical_test: "Practical test",
  role_play: "Role-play",
} as const;

/** "Average 4.5 of 5 over 2 rated criteria, 1 N/A". Missing answers are neither. */
export function averageLabel({
  mean,
  answers,
}: components["schemas"]["Evaluation"]) {
  const rated = answers.filter((a) => a.rating).length;
  const skipped = answers.filter((a) => a.not_applicable).length;
  const average =
    mean == null
      ? "No average, nothing is rated"
      : `Average ${mean} of 5 over ${rated} rated ${rated === 1 ? "criterion" : "criteria"}`;
  return average + (skipped ? `, ${skipped} N/A` : "");
}

/** "2026-12-28T10:00" in Algiers, which keeps UTC+1 all year, and back. */
export const fromAlgiers = (local: string) =>
  new Date(local + ":00+01:00").toISOString();
export const toAlgiers = (iso: string) =>
  new Date(Date.parse(iso) + 3600000).toISOString().slice(0, 16);

/** Adds days to a YYYY-MM-DD date. */
export function shift(on: string, days: number) {
  const value = new Date(on + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** "CV-0001 · Name", as far as either is known. */
export const applicant = (a: {
  source_id?: string | null;
  candidate?: string | null;
}) => [a.source_id ?? "Application", a.candidate].filter(Boolean).join(" · ");

export function hoursLabel(hours: components["schemas"]["WeeklyHours"][]) {
  return hours.length
    ? hours
        .map((h) => `${weekdays[h.weekday - 1]} ${h.starts}–${h.ends}`)
        .join(", ")
    : "No hours declared";
}
