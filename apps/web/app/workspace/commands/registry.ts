import "server-only";
import type { components } from "@doxa/api-client";
import { roles, type Role } from "../../roles";
import { canRequestStaff, requestView } from "../view";

export type Identity = Omit<components["schemas"]["Identity"], "id">;

/** A destination. Actions that change data link to the page that asks for confirmation. */
export type Command = {
  id: string;
  title: string;
  hint: string;
  href: string;
};

/**
 * `find` returns only entries within the user's record scope and whose workflow
 * state allows the action. Read records through Axum, which enforces both.
 */
type Source = {
  roles: readonly Exclude<Role, "candidate">[];
  find: (user: Identity) => Command[] | Promise<Command[]>;
};

const sources: Source[] = [
  {
    roles: ["manager", "hr", "recruiter", "coordinator", "assessor"],
    find: ({ role }) => [
      {
        id: "home",
        title: roles[role].title,
        hint: "Go to your workspace",
        href: "/workspace",
      },
      {
        id: "inbox",
        title: "Inbox",
        hint: "View pending actions",
        href: "/workspace?view=inbox",
      },
    ],
  },
  {
    roles: ["hr"],
    // The page checks which campaigns the account may read.
    find: () => [
      {
        id: "audit",
        title: "Audit timeline",
        hint: "See who did what, when and why",
        href: "/workspace/audit",
      },
    ],
  },
  {
    roles: ["manager"],
    find: (user) =>
      canRequestStaff(user)
        ? [
            {
              id: "new-request",
              title: "New staffing request",
              hint: "Start a request or continue the one in this tab",
              href: `/workspace?view=${requestView}`,
            },
          ]
        : [],
  },
];

export async function commandsFor(user: Identity) {
  const permitted = sources.filter((source) =>
    source.roles.some((role) => role === user.role),
  );
  return (
    await Promise.all(permitted.map((source) => source.find(user)))
  ).flat();
}
