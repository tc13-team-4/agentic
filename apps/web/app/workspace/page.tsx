import { z } from "zod";
import Preparation from "./preparation/editor";
import { preparationRequest } from "./preparation/store";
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
import { isRole, roles } from "../roles";
import { ThemeToggle } from "../theme-toggle";
import { loadRequest } from "./staffing/store";
import WorkspaceView from "./workspace-view";
import { loadCommands } from "./commands/load";
import { canOpenView } from "./view";
import { myApplications } from "./candidate/load";
import CandidatePortal from "./candidate/portal";
import { loadSchedule, myInterviews } from "./interviews/load";
import WeeklySchedule from "./interviews/schedule";
import Assignments from "./interviews/assignments";
import { CampaignFailure } from "./campaigns/failure";

export default async function Workspace({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string | string[];
    request?: string | string[];
    preparation?: string | string[];
    week?: string | string[];
  }>;
}) {
  const { view, request, preparation, week } = await searchParams;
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
        viewer={user.id}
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
  const selected =
    (role === "hr" || role === "recruiter") && request !== undefined && !view
      ? typeof request === "string" && z.uuid().safeParse(request).success
        ? await loadRequest(request)
        : { error: "This request is not available to your account." }
      : undefined;
  const requests = selected
    ? undefined
    : role === "manager" || role === "hr" || role === "recruiter"
      ? await staffingRequests()
      : undefined;
  const portal =
    view !== undefined ? undefined : role === "candidate" ? (
      <CandidatePortal
        title={roles.candidate.title}
        empty={roles.candidate.empty}
        note={roles.candidate.note}
        applications={await myApplications()}
      />
    ) : role === "coordinator" ? (
      await schedule(typeof week === "string" ? week : undefined)
    ) : role === "assessor" ? (
      <Assignments
        title={roles.assessor.title}
        empty={roles.assessor.empty}
        note={roles.assessor.note}
        assignments={await myInterviews()}
      />
    ) : undefined;
  return (
    <WorkspaceView
      viewer={user.id}
      connected={demoEnabled() && !!process.env.DOXA_GUIDE_TOKEN}
      user={{ role, department, display_name }}
      logout={logout}
      requests={requests}
      assistant={assistantOwner(user)}
      selected={selected}
      commands={role === "candidate" ? undefined : loadCommands}
      portal={portal}
    />
  );
}

async function schedule(week?: string) {
  const result = await loadSchedule(week);
  if ("data" in result)
    return (
      <WeeklySchedule title={roles.coordinator.title} schedule={result.data} />
    );
  return (
    <div className="work">
      <h1>{roles.coordinator.title}</h1>
      <CampaignFailure status={result.status === 403 ? 403 : 503} />
    </div>
  );
}
