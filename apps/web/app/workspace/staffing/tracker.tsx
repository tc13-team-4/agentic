import { ArrowDownWideNarrow, ListFilter } from "lucide-react";
import type { StaffingSummary, StaffingRecord } from "./store";

import { Time } from "./history";
import { launchStep } from "./launch-step";

type Request = StaffingSummary | StaffingRecord;
export function nextStep(r: Request) {
  switch (r.status) {
    case "clarification":
      return "Active · Reply to HR";
    case "draft":
      return "Resume your draft";
    case "submitted":
      return "HR director · Review request";
    case "approved": {
      const launch = launchStep(r, true);
      if (launch) return launch;
      if (!r.rubric_submitted_at)
        return r.rubric_updated_at
          ? "Resume your rubric"
          : "Prepare your rubric";
      if (!r.posting_submitted_at) return "Recruiter · Prepare posting";
      return "Ready for HR review";
    }
    case "denied":
      return "Closed · Read decision";
  }
}

function priority(r: StaffingSummary) {
  if (r.status === "clarification") return 0;
  if (r.status === "approved" && !r.rubric_submitted_at) return 1;
  if (r.status === "draft") return 1;
  if (r.status === "denied") return 3;
  return 2;
}

export function trackedRequests(
  records: StaffingSummary[],
  filter: string,
  order: string,
) {
  return records
    .filter((r) => !filter || r.status === filter)
    .sort((a, b) => {
      const updated = Date.parse(lastActivity(b)) - Date.parse(lastActivity(a));
      if (order === "target")
        return (
          (a.target_date || "~").localeCompare(b.target_date || "~") || updated
        );
      if (order === "recent") return updated;
      return priority(a) - priority(b) || updated;
    });
}

export function TrackerControls({
  filter,
  order,
  setFilter,
  setOrder,
}: {
  filter: string;
  order: string;
  setFilter: (value: string) => void;
  setOrder: (value: string) => void;
}) {
  return (
    <div className="tracker-controls">
      <label>
        <ListFilter size={16} />
        <select
          aria-label="Filter requests"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">All requests</option>
          <option value="clarification">Clarification requested</option>
          <option value="draft">Draft</option>
          <option value="submitted">In HR review</option>
          <option value="approved">Approved</option>
          <option value="denied">Denied</option>
        </select>
      </label>
      <label>
        <ArrowDownWideNarrow size={16} />
        <select
          aria-label="Sort requests"
          value={order}
          onChange={(e) => setOrder(e.target.value)}
        >
          <option value="priority">Your actions first</option>
          <option value="recent">Recently updated</option>
          <option value="target">Target date</option>
        </select>
      </label>
    </div>
  );
}

export function lastActivity(r: Request) {
  return [
    r.rubric_updated_at,
    r.posting_updated_at,
    r.launch_changed_at,
  ].reduce<string>(
    (latest, at) => (at && Date.parse(at) > Date.parse(latest) ? at : latest),
    r.updated_at,
  );
}

export function PreparationProgress({ record: r }: { record: StaffingRecord }) {
  const steps = [
    {
      owner: "Recruiter",
      task: "Job posting",
      saved: r.posting_updated_at,
      sent: r.posting_submitted_at,
    },
    {
      owner: "You",
      task: "Evaluation rubric",
      saved: r.rubric_updated_at,
      sent: r.rubric_submitted_at,
    },
  ];
  return (
    <section aria-label="Preparation" className="my-4 text-sm">
      <ul className="divide-y divide-(--line)">
        {steps.map(({ owner, task, saved, sent }) => (
          <li key={task} className="flex flex-wrap justify-between gap-2 py-3">
            <span>
              <strong className="font-medium">{task}</strong> · {owner}
            </span>
            <span className="text-(--muted)">
              {sent ? (
                <>
                  Submitted · <Time value={sent} />
                </>
              ) : saved ? (
                <>
                  Draft saved · <Time value={saved} />
                </>
              ) : (
                "Not started"
              )}
            </span>
          </li>
        ))}
      </ul>
      <a className="secondary mt-2" href={"/workspace?preparation=" + r.id}>
        {r.rubric_submitted_at
          ? r.launch_stage
            ? "View rubric and versions"
            : "View rubric"
          : r.rubric_updated_at
            ? "Resume rubric"
            : "Prepare rubric"}
      </a>
    </section>
  );
}
