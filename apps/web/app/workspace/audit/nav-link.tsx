import "./audit.css";
import { History } from "lucide-react";
import Link from "next/link";

export default function AuditLink({ current }: { current: boolean }) {
  return (
    <Link
      href="/workspace/audit"
      title="Audit timeline"
      onClick={(event) => event.currentTarget.closest("dialog")?.close()}
      aria-current={current ? "page" : undefined}
    >
      <History size={18} />
      <span>Audit timeline</span>
    </Link>
  );
}
