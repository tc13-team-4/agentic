import type { Identity } from "./commands/registry";

export const requestView = "new-request";

export function canRequestStaff(user: Identity) {
  return user.role === "manager" && Boolean(user.department);
}

// Each view named in the address repeats its own access check on the server.
const views = new Map([
  [requestView, canRequestStaff],
  ["inbox", (user: Identity) => user.role !== "candidate"],
]);

export function canOpenView(user: Identity, view: string | string[]) {
  return typeof view === "string" && Boolean(views.get(view)?.(user));
}
