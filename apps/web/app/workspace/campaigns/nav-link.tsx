import "../audit/audit.css";
import { FolderOpen } from "lucide-react";
import Link from "next/link";

export default function CampaignsLink({ current }: { current: boolean }) {
  return (
    <Link
      href="/workspace/campaigns"
      title="Applications"
      onClick={(event) => event.currentTarget.closest("dialog")?.close()}
      aria-current={current ? "page" : undefined}
    >
      <FolderOpen size={18} />
      <span>Applications</span>
    </Link>
  );
}
