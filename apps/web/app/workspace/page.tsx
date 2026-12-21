import { Wordmark } from "@doxa/ui";
import { LogOut } from "lucide-react";
import { redirect } from "next/navigation";
import {
  assistantOwner,
  identity,
  demoEnabled,
  staffingRequests,
} from "../session";
import { signOut } from "../actions";
import { isRole } from "../roles";
import { ThemeToggle } from "../theme-toggle";
import WorkspaceView from "./workspace-view";
import { loadCommands } from "./commands/load";
import { canOpenView } from "./view";

export default async function Workspace({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const { view } = await searchParams;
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
        <ThemeToggle />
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
  const { role, department, display_name } = user;
  if (view !== undefined && !canOpenView(user, view))
    return (
      <main className="entry">
        <ThemeToggle />
        <div>
          <Wordmark />
          <h1>Page unavailable</h1>
          <p role="alert">
            This page does not exist or your account cannot open it.
          </p>
          <a className="primary" href="/workspace">
            Go to your workspace
          </a>
        </div>
      </main>
    );
  const requests =
    role === "manager" || role === "hr" || role === "recruiter"
      ? await staffingRequests()
      : undefined;
  return (
    <WorkspaceView
      connected={demoEnabled() && !!process.env.DOXA_GUIDE_TOKEN}
      user={{ role, department, display_name }}
      logout={logout}
      requests={requests}
      assistant={assistantOwner(user)}
      commands={role === "candidate" ? undefined : loadCommands}
    />
  );
}
