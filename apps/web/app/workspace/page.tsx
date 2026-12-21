import { Wordmark } from "@doxa/ui";
import { LogOut } from "lucide-react";
import { redirect } from "next/navigation";
import { identity, demoEnabled, staffingRequests } from "../session";
import { signOut } from "../actions";
import { isRole } from "../roles";
import { ThemeToggle } from "../theme-toggle";
import WorkspaceView from "./workspace-view";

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
  const requests =
    role === "manager" || role === "hr" ? await staffingRequests() : undefined;
  return (
    <WorkspaceView
      connected={demoEnabled() && !!process.env.DOXA_GUIDE_TOKEN}
      user={{ role, department, display_name }}
      logout={logout}
      requests={requests}
    />
  );
}
