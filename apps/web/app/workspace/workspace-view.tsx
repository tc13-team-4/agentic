"use client";

import { useState } from "react";
import { Wordmark, EmptyState } from "@doxa/ui";
import type { components } from "@doxa/api-client";
import { roles } from "../roles";
import { ThemeToggle } from "../theme-toggle";
import Sidebar from "./sidebar";
import Requests from "./staffing/requests";

export default function WorkspaceView({
  user,
  logout,
  connected = false,
  home = "/workspace",
}: {
  user: Omit<components["schemas"]["Identity"], "id">;
  logout?: React.ReactNode;
  connected?: boolean;
  home?: string;
}) {
  const { label, title, Icon, empty, note } = roles[user.role];
  const [requestOpen, setRequestOpen] = useState(false);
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
          setRequestOpen(false);
          window.scrollTo(0, 0);
        }}
        aria-current="page"
        title={title}
      >
        <Icon size={18} />
        <span>{title}</span>
      </a>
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
        {user.role === "manager" ? (
          <Requests
            connected={connected}
            open={requestOpen}
            setOpen={setRequestOpen}
            department={user.department ?? ""}
          />
        ) : (
          <div className="work">
            <h1>{title}</h1>
            <EmptyState title={empty}>{note}</EmptyState>
          </div>
        )}
      </main>
    </div>
  );
}
