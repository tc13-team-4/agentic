import Preparation from "./preparation/editor";
import { preparationRequest } from "./preparation/store";
import { Wordmark } from "@doxa/ui";
import { LogOut } from "lucide-react";
import { redirect } from "next/navigation";
import { identity, demoEnabled, staffingRequests } from "../session";
import { signOut } from "../actions";
import { isRole } from "../roles";
import { ThemeToggle } from "../theme-toggle";
import WorkspaceView from "./workspace-view";
import { loadCommands } from "./commands/load";
import { canOpenView } from "./view";

export default async function Workspace({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string | string[];
    preparation?: string | string[];
  }>;
}) {
  const { view, preparation } = await searchParams;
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
  if (preparation !== undefined) {
    const result =
      typeof preparation === "string"
        ? await preparationRequest(preparation)
        : null;
    return (
      <WorkspaceView
        user={{ role, department, display_name }}
        logout={logout}
        commands={role === "candidate" ? undefined : loadCommands}
      >
        {result?.data &&
        (role === "manager" || role === "hr" || role === "recruiter") ? (
          <Preparation
            key={String(preparation)}
            initial={result.data}
            id={String(preparation)}
            role={role}
          />
        ) : (
          <div className="work">
            <h1>Preparation unavailable</h1>
            <p role="alert">{result?.error ?? "This record is unavailable."}</p>
            <a href="/workspace" className="quiet">
              Back to workspace
            </a>
          </div>
        )}
      </WorkspaceView>
    );
  }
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
      commands={role === "candidate" ? undefined : loadCommands}
    />
  );
}
