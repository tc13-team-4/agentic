import { Wordmark, EmptyState } from "@doxa/ui";
import { LogOut } from "lucide-react";
import { redirect } from "next/navigation";
import { identity } from "../session";
import { signOut } from "../actions";
import { isRole, roles } from "../roles";
import Sidebar from "./sidebar";

export default async function Workspace() {
  const user = await identity();
  if (!user) redirect("/?error=expired");
  const logout = (
    <form action={signOut}>
      <button className="logout">
        <LogOut size={16} />
        Sign out
      </button>
    </form>
  );
  if (typeof user === "string" || !isRole(user.role))
    return (
      <main className="entry">
        <div>
          <Wordmark />
          <h1>Workspace unavailable</h1>
          <p role="alert">
            {user === "unavailable"
              ? "We could not load your account. Refresh to try again."
              : "This account has no workspace. Contact your administrator."}
          </p>
          {logout}
        </div>
      </main>
    );
  const { label, title, Icon, empty, note } = roles[user.role];
  const candidate = user.role === "candidate";
  const nav = (
    <nav aria-label="Workspace">
      <a href="/workspace" aria-current="page" title={title}>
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
          {logout}
        </div>
        <div className="work">
          <h1>{title}</h1>
          <EmptyState title={empty}>{note}</EmptyState>
        </div>
      </main>
    </div>
  );
}
