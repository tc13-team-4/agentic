"use client";

import { useState } from "react";
import { Wordmark, EmptyState } from "@doxa/ui";
import type { components } from "@doxa/api-client";
import { roles } from "../roles";
import { ThemeToggle } from "../theme-toggle";
import Sidebar from "./sidebar";
import Requests from "./staffing/requests";
import AuditLink from "./audit/nav-link";
import { SubmittedRequests } from "./staffing/records";
import type { StaffingRecord, StaffingSummary } from "./staffing/store";
import CommandPalette from "./commands/command-palette";
import type { Loaded } from "./commands/load";
import { AssistantButton, AssistantPanel } from "./assistant/panel";
import { useRequestView } from "./use-request-view";

export default function WorkspaceView({
  user,
  logout,
  connected = false,
  home = "/workspace",
  children,
  requests,
  commands,
  assistant,
}: {
  user: Omit<components["schemas"]["Identity"], "id">;
  logout?: React.ReactNode;
  connected?: boolean;
  home?: string;
  children?: React.ReactNode;
  /** Null when loading failed. Omitted in the standalone preview, which saves nothing. */
  requests?: StaffingSummary[] | null;
  commands?: () => Promise<Loaded>;
  /** The signed-in account ID when the assistant is available. */
  assistant?: string;
}) {
  const { label, title, Icon, empty, note } = roles[user.role];
  const [requestOpen, setRequestOpen] = useRequestView(home);
  const [record, setRecord] = useState<StaffingRecord | null>(null);
  const candidate = user.role === "candidate";
  const nav = (
    <nav aria-label="Workspace">
      <a
        href={home}
        onClick={(event) => {
          if (
            user.role !== "manager" ||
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
        aria-current={children ? undefined : "page"}
        title={title}
      >
        <Icon size={18} />
        <span>{title}</span>
      </a>
      {user.role === "hr" && <AuditLink current={!!children} />}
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
        {children ? (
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
          <SubmittedRequests role={user.role} records={requests ?? null} />
        ) : (
          <div className="work">
            <h1>{title}</h1>
            <EmptyState title={empty}>{note}</EmptyState>
          </div>
        )}
      </main>
      {assistant && (
        <AssistantPanel
          owner={assistant}
          hint={
            user.role === "manager"
              ? "Describe a new hiring need, ask where a request stands, or change one of your drafts. You review everything before it is saved."
              : "Ask where a submitted request stands. Decisions stay in the workspace."
          }
        />
      )}
    </div>
  );
}
