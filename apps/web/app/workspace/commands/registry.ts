import "server-only";
import type { components } from "@doxa/api-client";
import { roles, type Role } from "../../roles";
import { connection } from "../../session";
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

/** At most this many record shortcuts are offered, oldest first as in the inbox. */
export const recordLimit = 8;

const recordActions = {
  review: { verb: "Review request", target: "request" },
  clarify: { verb: "Reply to HR", target: "request" },
  posting: { verb: "Prepare posting", target: "preparation" },
  rubric: { verb: "Finalize rubric", target: "preparation" },
  launch: { verb: "Review launch", target: "preparation" },
  activate: { verb: "Activate campaign", target: "preparation" },
  inquiry: { verb: "Give your opinion", target: "inquiry" },
  no_hire: { verb: "Approve no-hire", target: "closure" },
  close: { verb: "Record closure", target: "closure" },
} as const;

/**
 * Shortcuts to records waiting for this user, read with the user's own token.
 * Axum filters them by role, record scope and workflow state, and the page
 * checks again on arrival. A shortcut only opens the record; any change still
 * goes through that page and its confirmation. Returns null if unreadable.
 */
export async function recordsFor(user: Identity): Promise<Command[] | null> {
  const server = await connection();
  if (!server) return null;
  const signal = AbortSignal.timeout(8000);
  const [inbox, drafts] = await Promise.all([
    server.api.GET("/v1/inbox", { headers: server.headers, signal }),
    user.role === "manager"
      ? server.api.GET("/v1/staffing-requests", {
          headers: server.headers,
          signal,
        })
      : undefined,
  ]);
  if (!inbox.data || (drafts && !drafts.data)) return null;
  const pending = inbox.data.items.map(
    ({
      action,
      request_id,
      job_title,
      department,
      revision,
      inquiry,
      campaign,
    }) => {
      const { verb, target } = recordActions[action];
      return {
        id: `${action}-${inquiry ?? campaign ?? request_id}`,
        title: `${action === "review" && revision > 1 ? "Review resubmission" : verb}: ${job_title}`,
        hint: department,
        href: inquiry
          ? `/workspace/campaigns/inquiries/${inquiry}`
          : campaign
            ? `/workspace/campaigns/${campaign}/closure`
            : `/workspace?${target}=${request_id}`,
      };
    },
  );
  const continued = (drafts?.data ?? [])
    .filter(({ status }) => status === "draft")
    .map(({ id, job_title, department }) => ({
      id: `draft-${id}`,
      title: `Continue draft: ${job_title.trim() || "Untitled request"}`,
      hint: department || "Staffing request",
      href: `/workspace?request=${id}`,
    }));
  return [...pending, ...continued].slice(0, recordLimit);
}
