import { EmptyState } from "@doxa/ui";

const failures: Record<number, [string, string]> = {
  403: [
    "No access to applications",
    "Only HR and the campaign’s recruiter can open its applications.",
  ],
  404: [
    "Campaign not available",
    "It is not active, or you are not its recruiter.",
  ],
  503: ["Applications unavailable", "Refresh to try again shortly."],
};

export function CampaignFailure({ status }: { status: number }) {
  const [title, note] = failures[status] ?? failures[503];
  return (
    <div role="status">
      <EmptyState title={title}>{note}</EmptyState>
    </div>
  );
}
