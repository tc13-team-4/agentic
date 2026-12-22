import "../../campaigns.css";
import { EmptyState } from "@doxa/ui";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { auditApi, read } from "../../../audit/api";
import { Frame } from "../../../audit/frame";
import { identity } from "../../../../session";
import { CampaignState, Closure } from "../../closure";

/** Closing a campaign without finalists, opened from the inbox or the campaign. */
export default async function ClosurePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const api = await auditApi();
  const result = /^[0-9a-f-]{36}$/i.test(id)
    ? await read(
        api.GET("/v1/campaigns/{id}/closure", { params: { path: { id } } }),
      )
    : { status: 404 };
  const data = "data" in result ? result.data : null;
  const status = "status" in result ? result.status : 503;
  const me = await identity();
  const manager = typeof me === "object" && me?.role === "manager";
  return (
    <Frame>
      <Link
        className="audit-link mb-6 inline-flex items-center gap-2"
        href={manager ? "/workspace?view=inbox" : "/workspace/campaigns/" + id}
      >
        <ArrowLeft size={16} />
        {manager ? "Inbox" : "Applications"}
      </Link>
      {!data ? (
        <>
          <h1>Close without finalists</h1>
          <div role="status">
            {status === 503 ? (
              <EmptyState title="Closure unavailable">
                Refresh to try again shortly.
              </EmptyState>
            ) : status === 403 ? (
              <EmptyState title="No access to closure">
                Only HR, the request’s manager and the campaign’s recruiter can
                open it.
              </EmptyState>
            ) : (
              <EmptyState title="Campaign not available">
                It does not exist, or it is not yours to follow.
              </EmptyState>
            )}
          </div>
        </>
      ) : (
        <>
          <h1>{data.campaign.title}</h1>
          <p className="campaign-meta">
            {data.campaign.reference} · Profile V{data.campaign.profile_version}{" "}
            · {data.vacancies} vacancies
            <CampaignState closedAt={data.campaign.closed_at} />
          </p>
          <Closure data={data} />
        </>
      )}
    </Frame>
  );
}
