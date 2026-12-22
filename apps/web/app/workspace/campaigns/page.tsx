import "./campaigns.css";
import { EmptyState } from "@doxa/ui";
import Link from "next/link";
import { auditApi, read } from "../audit/api";
import { Frame } from "../audit/frame";
import { CampaignState } from "./closure";
import { CampaignFailure } from "./failure";

export default async function CampaignsPage() {
  const api = await auditApi();
  const result = await read(api.GET("/v1/campaigns"));
  return (
    <Frame>
      <h1>Applications</h1>
      {!("data" in result) ? (
        <CampaignFailure status={result.status} />
      ) : !result.data.length ? (
        <div role="status">
          <EmptyState title="No active campaigns">
            Campaigns appear here once they are launched and you can open their
            applications.
          </EmptyState>
        </div>
      ) : (
        <ul aria-label="Active campaigns" className="campaign-list">
          {result.data.map((campaign) => (
            <li key={campaign.id}>
              <Link href={"/workspace/campaigns/" + campaign.id}>
                {campaign.title}
              </Link>
              <span>
                {campaign.reference} · V{campaign.profile_version} ·{" "}
                {campaign.applications} applications
                {campaign.incomplete > 0 &&
                  ` · ${campaign.incomplete} incomplete`}
                <CampaignState closedAt={campaign.closed_at} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Frame>
  );
}
