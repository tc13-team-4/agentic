import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Failure } from "../../failure";
import { period } from "../../format";
import { Frame } from "../../frame";
import { CampaignHistory } from "../../history";
import { loadHistory } from "../../load";

export default async function CampaignHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { from, to, view } = await searchParams;
  const result = await loadHistory({
    campaign: (await params).id,
    from,
    to,
    view: view ?? "campaign",
  });
  const history = "data" in result ? result.data : null;
  const query = history?.query;
  const link = (view: string) =>
    "?" + new URLSearchParams({ from: query!.from!, to: query!.to!, view });
  return (
    <Frame>
      <Link
        className="audit-link mb-6 inline-flex items-center gap-2"
        href="/workspace/audit"
      >
        <ArrowLeft size={16} />
        Audit timeline
      </Link>
      <h1>Campaign history</h1>
      {!history ? (
        <Failure status={"status" in result ? result.status : 503} />
      ) : (
        <>
          {query?.from && query.to && (
            <nav aria-label="Range" className="audit-range">
              <Link
                href={link("campaign")}
                aria-current={query.view === "campaign" ? "page" : undefined}
              >
                Full history
              </Link>
              <Link
                href={link("decisions")}
                aria-current={query.view === "decisions" ? "page" : undefined}
              >
                Only decisions in {period(query.from, query.to)}
              </Link>
            </nav>
          )}
          <CampaignHistory history={history} />
        </>
      )}
    </Frame>
  );
}
