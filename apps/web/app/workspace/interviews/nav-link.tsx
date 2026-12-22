import { CalendarClock } from "lucide-react";
import Link from "next/link";

/** The assessor's own expertise and weekly hours. */
export default function ExpertiseLink({ current }: { current: boolean }) {
  return (
    <Link
      href="/workspace/interviews/expertise"
      title="Expertise and availability"
      onClick={(event) => event.currentTarget.closest("dialog")?.close()}
      aria-current={current ? "page" : undefined}
    >
      <CalendarClock size={18} />
      <span>Expertise and availability</span>
    </Link>
  );
}
