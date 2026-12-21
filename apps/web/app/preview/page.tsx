import { notFound } from "next/navigation";
import WorkspaceView from "../workspace/workspace-view";

export default function Preview() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <WorkspaceView
      home="/preview"
      user={{ role: "manager", display_name: "Nassim", department: "Sales" }}
    />
  );
}
