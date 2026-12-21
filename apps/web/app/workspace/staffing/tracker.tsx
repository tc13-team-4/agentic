import { ArrowDownWideNarrow, ListFilter } from "lucide-react";
import type { StaffingSummary, StaffingRecord } from "./store";

type Request = StaffingSummary | StaffingRecord;
export function nextStep(r: Request) {
  switch (r.status) {
    case "clarification":
      return "Active · Reply to HR";
    case "draft":
      return "Resume your draft";
    case "submitted":
      return "HR director · Review request";
    case "approved":
      return "Recruiter · Prepare posting";
    case "denied":
      return "Closed · Read decision";
  }
}

function priority(r: StaffingSummary) {
  if (r.status === "clarification") return 0;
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
      const updated = Date.parse(b.updated_at) - Date.parse(a.updated_at);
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
