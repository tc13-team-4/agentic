import "../../../audit/audit.css";
import "../../campaigns.css";
import { EmptyState } from "@doxa/ui";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { auditApi, read } from "../../../audit/api";
import { Frame } from "../../../audit/frame";
import { applicant } from "../../../interviews/format";
import { EvaluationReport } from "../../../interviews/report";
import { href } from "../../[id]/state";

const failures: Record<number, [string, string]> = {
  403: [
    "No access to evaluations",
    "Only HR and the campaign’s recruiter can read them.",
  ],
  404: [
    "Evaluations not available",
    "This application does not exist, or you are not its campaign’s recruiter.",
  ],
  503: ["Evaluations unavailable", "Refresh to try again shortly."],
};

/** The submitted evaluations of one application. */
export default async function EvaluationsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const api = await auditApi();
  const result = /^[0-9a-f-]{36}$/i.test(id)
    ? await read(
        api.GET("/v1/applications/{id}/evaluations", {
          params: { path: { id } },
        }),
      )
    : { status: 404 };
  const evaluations = "data" in result ? result.data : null;
  const first = evaluations?.[0]?.interview;
  const [title, note] = evaluations
    ? ["No submitted evaluation", "Reports appear here once submitted."]
    : (failures["status" in result ? result.status : 503] ?? failures[503]);
  return (
    <Frame>
      <Link
        className="audit-link mb-6 inline-flex items-center gap-2"
        href={
          first
            ? `/workspace/campaigns/${first.campaign.id}${href({ view: "split", open: id })}`
            : "/workspace/campaigns"
        }
      >
        <ArrowLeft size={16} />
        {first ? "Application" : "Applications"}
      </Link>
      <h1>
        {first
          ? "Evaluations of " + applicant(first.application)
          : "Evaluations"}
      </h1>
      {!first ? (
        <div role="status">
          <EmptyState title={title}>{note}</EmptyState>
        </div>
      ) : (
        <>
          <p className="campaign-meta">
            {first.campaign.title} · {first.campaign.reference}
          </p>
          <div className="evaluation-reports">
            {evaluations?.map((evaluation) => {
              const { id, skill, profile_version } = evaluation.interview;
              return (
                <section key={id} aria-labelledby={"report-" + id}>
                  <h2 id={"report-" + id}>{skill}</h2>
                  <p className="campaign-candidate">
                    Rubric V{profile_version}
                  </p>
                  <EvaluationReport evaluation={evaluation} />
                </section>
              );
            })}
          </div>
        </>
      )}
    </Frame>
  );
}
