import "../../../audit/audit.css";
import { EmptyState } from "@doxa/ui";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { auditApi, read } from "../../../audit/api";
import { Frame } from "../../../audit/frame";
import { applicant } from "../../format";
import { EvaluationForm } from "./form";
import { EvaluationReport } from "../../report";

const failures: Record<number, [string, string]> = {
  403: ["No access to evaluations", "Only the assigned assessor can open it."],
  404: [
    "Evaluation not available",
    "It is not assigned to you, or your assignment has ended.",
  ],
  503: ["Evaluation unavailable", "Refresh to try again shortly."],
};

export default async function EvaluationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const api = await auditApi();
  const result = /^[0-9a-f-]{36}$/i.test(id)
    ? await read(
        api.GET("/v1/interviews/{id}/evaluation", { params: { path: { id } } }),
      )
    : { status: 404 };
  const evaluation = "data" in result ? result.data : null;
  const [title, note] =
    failures["status" in result ? result.status : 503] ?? failures[503];
  return (
    <Frame>
      <Link
        className="audit-link mb-6 inline-flex items-center gap-2"
        href="/workspace"
      >
        <ArrowLeft size={16} />
        My assignments
      </Link>
      {!evaluation ? (
        <>
          <h1>Evaluation</h1>
          <div role="status">
            <EmptyState title={title}>{note}</EmptyState>
          </div>
        </>
      ) : (
        <>
          <h1>
            {evaluation.interview.skill} evaluation ·{" "}
            {applicant(evaluation.interview.application)}
          </h1>
          <p className="mt-1 text-sm text-(--muted)">
            {evaluation.interview.campaign.title} ·{" "}
            {evaluation.interview.campaign.reference} · Rubric V
            {evaluation.interview.profile_version}
          </p>
          {evaluation.submitted_at ? (
            <EvaluationReport evaluation={evaluation} />
          ) : (
            <EvaluationForm initial={evaluation} />
          )}
        </>
      )}
    </Frame>
  );
}
