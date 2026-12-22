import { LogOut } from "lucide-react";
import { redirect } from "next/navigation";
import { signOut } from "../../actions";
import { assistantOwner, identity } from "../../session";
import { loadCommands } from "../commands/load";
import WorkspaceView from "../workspace-view";

export async function Frame({ children }: { children: React.ReactNode }) {
  const user = await identity();
  // The workspace page explains missing, denied and unavailable accounts.
  if (!user || typeof user === "string") redirect("/workspace");
  const { role, department, display_name } = user;
  return (
    <WorkspaceView
      viewer={user.id}
      user={{ role, department, display_name }}
      assistant={assistantOwner(user)}
      commands={role === "candidate" ? undefined : loadCommands}
      logout={
        <form action={signOut}>
          <button className="logout">
            <LogOut size={16} />
            Sign out
          </button>
        </form>
      }
    >
      <div className="work">{children}</div>
    </WorkspaceView>
  );
}
