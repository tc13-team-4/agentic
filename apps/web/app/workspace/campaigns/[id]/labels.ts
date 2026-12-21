import type { components } from "@doxa/api-client";

type Document = components["schemas"]["Document"];
type Status = components["schemas"]["Application"]["status"];

export const statusLabels: Record<Status, string> = {
  received: "Received",
  deferred: "Deferred",
  shortlisted: "Shortlisted",
  rejected: "Rejected",
  forwarded: "Forwarded to evaluation",
};

export const problems: Record<Document["extraction"], string> = {
  readable: "",
  no_text: "No extractable text",
  unreadable: "Unreadable file",
  missing: "File missing",
};

export const received = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "Africa/Algiers",
});

/** `received` → `Received`, `in_review` → `In review`. */
export const stage = (status: string) =>
  status.charAt(0).toUpperCase() + status.slice(1).replaceAll("_", " ");
