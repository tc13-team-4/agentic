import { notFound } from "next/navigation";
import WorkspaceView from "../workspace/workspace-view";
import { commandsFor, type Identity } from "../workspace/commands/registry";

const user: Identity = {
  role: "manager",
  display_name: "Nassim",
  department: "Sales",
};

async function previewCommands() {
  "use server";
  if (process.env.NODE_ENV !== "development") notFound();
  const commands = await commandsFor(user);
  return {
    commands: commands.map((command) => ({
      ...command,
      href: command.href.replace("/workspace", "/preview"),
    })),
  };
}

export default function Preview() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <WorkspaceView home="/preview" user={user} commands={previewCommands} />
  );
}
