"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Mail } from "lucide-react";
import InboxList from "./inbox/list";
import { useInbox } from "./inbox/use-inbox";
import { Wordmark, EmptyState } from "@doxa/ui";
import type { components } from "@doxa/api-client";
import { roles, type Role } from "../roles";
import { ThemeToggle } from "../theme-toggle";
import Sidebar from "./sidebar";
import Requests from "./staffing/requests";
import AuditLink from "./audit/nav-link";
import CampaignsLink from "./campaigns/nav-link";
import ExpertiseLink from "./interviews/nav-link";
import { SubmittedRequests } from "./staffing/records";
import type { Result, StaffingRecord, StaffingSummary } from "./staffing/store";
import CommandPalette from "./commands/command-palette";
import type { Loaded } from "./commands/load";
import { AssistantButton, AssistantPanel } from "./assistant/panel";
import { useRequestView } from "./use-request-view";

const hints: Partial<Record<Role, string>> = {
  manager:
    "Describe a new hiring need, ask where a request stands, or change one of your drafts. You review everything before it is saved.",
  hr: "Ask where a submitted request stands. Decisions stay in the workspace.",
  coordinator:
    "Ask to plan a campaign’s interviews, with the length and the dates. You review the plan before anything is booked.",
};

export default function WorkspaceView({
  user,
  viewer,
  logout,
  connected = false,
  home = "/workspace",
  children,
  requests,
  selected,
  commands,
  assistant,
  portal,
}: {
  user: Omit<components["schemas"]["Identity"], "id">;
  viewer?: string;
  logout?: React.ReactNode;
  connected?: boolean;
  home?: string;
  children?: React.ReactNode;
  /** Null when loading failed. Omitted in the standalone preview, which saves nothing. */
  selected?: Result;
  requests?: StaffingSummary[] | null;
  commands?: () => Promise<Loaded>;
  /** The signed-in account ID when the assistant is available. */
  assistant?: string;
  /** The role's own home: the candidate's applications, the coordinator's
   * schedule or the assessor's interviews. */
  portal?: React.ReactNode;
}) {
  const { label, title, Icon, empty, note } = roles[user.role];
  const [requestOpen, setRequestOpen] = useRequestView(home);
  const [record, setRecord] = useState<StaffingRecord | null>(null);
  const candidate = user.role === "candidate";
  const pathname = usePathname();
  const inboxOpen =
    useSearchParams().get("view") === "inbox" &&
    !!viewer &&
    !candidate &&
    !children;
  const inbox = useInbox(candidate ? undefined : viewer, inboxOpen);
  const nav = (
    <nav aria-label="Workspace">
      {viewer && !candidate && (
        <a
          href="/workspace?view=inbox"
          title="Inbox"
          aria-label="Inbox"
          aria-current={inboxOpen ? "page" : undefined}
        >
          <Mail size={18} />
          <span>Inbox</span>
          {!!inbox.items?.length && (
            <span className="ml-auto text-xs tabular-nums">
              {inbox.items.length}
            </span>
          )}
        </a>
      )}
      <a
        href={home}
        onClick={(event) => {
          if (
            children ||
            user.role !== "manager" ||
            inboxOpen ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          event.currentTarget.closest("dialog")?.close();
          setRecord(null);
          setRequestOpen(false);
          window.scrollTo(0, 0);
        }}
        aria-current={children || inboxOpen ? undefined : "page"}
        title={title}
      >
        <Icon size={18} />
        <span>{title}</span>
      </a>
      {user.role === "hr" && (
        <AuditLink current={pathname === "/workspace/audit"} />
      )}
      {(user.role === "hr" || user.role === "recruiter") && (
        <CampaignsLink current={pathname.startsWith("/workspace/campaigns")} />
      )}
      {user.role === "assessor" && (
        <ExpertiseLink
          current={pathname === "/workspace/interviews/expertise"}
        />
      )}
    </nav>
  );
  return (
    <div className={candidate ? "portal" : "workspace"}>
      {candidate ? (
        <header>
          <Wordmark />
          {nav}
        </header>
      ) : (
        <Sidebar>{nav}</Sidebar>
      )}
      <main className="content">
        <div className="identity">
          {commands && <CommandPalette load={commands} />}
          {assistant && <AssistantButton />}
          <div>
            <strong>{user.display_name}</strong>
            <span>
              {label}
              {user.department && " · " + user.department}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            {logout}
          </div>
        </div>
        {inboxOpen ? (
          <InboxList {...inbox} role={label} />
        ) : children ? (
          children
        ) : user.role === "manager" ? (
          <Requests
            connected={connected}
            initial={requests}
            open={requestOpen}
            setOpen={setRequestOpen}
            record={record}
            setRecord={setRecord}
            department={user.department ?? ""}
          />
        ) : user.role === "hr" || user.role === "recruiter" ? (
          <SubmittedRequests
            key={selected?.record?.id ?? (selected ? "missing" : "list")}
            selected={selected}
            role={user.role}
            records={requests ?? null}
          />
        ) : portal ? (
          portal
        ) : (
          <div className="work">
            <h1>{title}</h1>
            <EmptyState title={empty}>{note}</EmptyState>
          </div>
        )}
      </main>
      {assistant && (
        <AssistantPanel owner={assistant} hint={hints[user.role] ?? ""} />
      )}
    </div>
  );
}
