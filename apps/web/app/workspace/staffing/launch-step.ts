import type { StaffingRecord, StaffingSummary } from "./store";

/** Who acts next on the launch package. Null before both parts reach HR once. */
export function launchStep(
  r: StaffingRecord | StaffingSummary,
  manager = false,
) {
  switch (r.launch_stage) {
    case "review":
      return "Ready for HR review";
    case "returned":
    case "revising":
      if (!r.rubric_submitted_at && (manager || r.posting_submitted_at))
        return manager ? "Revise your rubric" : "Manager · Revise rubric";
      return "Recruiter · Revise posting";
    case "approved":
      return r.campaign_version
        ? `Recruiter · Apply version ${r.launch_version}`
        : "Recruiter · Activate campaign";
    case "active":
      return `${r.campaign_reference} · Version ${r.launch_version}`;
    case "closed":
      return `${r.campaign_reference} · Closed without a hire`;
    default:
      return null;
  }
}
