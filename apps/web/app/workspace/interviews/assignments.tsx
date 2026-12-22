import "../campaigns/campaigns.css";
import "../staffing/staffing.css";
import "./interviews.css";
import type { components } from "@doxa/api-client";
import { EmptyState } from "@doxa/ui";
import Link from "next/link";
import { date, formats } from "./format";
import { Times } from "./times";

type Assignment = components["schemas"]["Assignment"];

const evaluationPath = (interview: string) =>
  `/workspace/interviews/${interview}/evaluation`;

function Card({ assignment }: { assignment: Assignment }) {
  const { interview, criteria, documents, active, evaluation } = assignment;
  const heading = "interview-" + interview.id;
  return (
    <article className="interview-card" aria-labelledby={heading}>
      <h3 id={heading}>
        {interview.skill} interview ·{" "}
        {interview.application.source_id ?? "Application"}
      </h3>
      <p className="campaign-meta !m-0">
        {interview.campaign.title} · {interview.campaign.reference} · Profile V
        {interview.profile_version}
        {interview.application.candidate &&
          " · " + interview.application.candidate}
      </p>
      <dl>
        <dt>Time</dt>
        <dd>
          <Times interview={interview} />
        </dd>
        <dt>Format</dt>
        <dd>
          {formats[interview.format]} · {interview.duration_minutes} minutes
        </dd>
        <dt>{interview.format === "video" ? "Meeting link" : "Address"}</dt>
        <dd>{interview.location}</dd>
        {interview.preparation && (
          <>
            <dt>Preparation</dt>
            <dd>{interview.preparation}</dd>
          </>
        )}
      </dl>
      {!!criteria.length && (
        <section aria-label="Rubric">
          <h4>Rubric</h4>
          <ul className="grid gap-2 text-sm">
            {criteria.map((c) => (
              <li key={c.criterion}>
                {c.criterion}{" "}
                <span className="text-(--muted)">· {c.method}</span>
                <details className="mt-1">
                  <summary className="cursor-pointer text-(--muted)">
                    Scoring guidance
                  </summary>
                  <ol className="ml-5 list-decimal">
                    {c.anchors.map((a, n) => (
                      <li key={n}>{a}</li>
                    ))}
                  </ol>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-label="Documents">
        <h4>Documents</h4>
        {active ? (
          <>
            <ul className="grid gap-1 text-sm">
              {documents.map((d) => (
                <li key={d.id} className="campaign-document">
                  {d.available ? (
                    <a
                      href={`/workspace/documents/${interview.application.id}/${d.id}`}
                      target="_blank"
                      rel="noopener"
                    >
                      {d.name}
                    </a>
                  ) : (
                    <span>{d.name}</span>
                  )}
                </li>
              ))}
            </ul>
            {interview.access_ends_at && (
              <p className="campaign-candidate">
                Available until{" "}
                {date.format(new Date(interview.access_ends_at))}
              </p>
            )}
          </>
        ) : (
          <p className="campaign-candidate">
            Your access to this application has ended.
          </p>
        )}
      </section>
      <Link
        className="secondary justify-self-start"
        href={evaluationPath(interview.id)}
      >
        {evaluation ? "Continue evaluation" : "Start evaluation"}
      </Link>
    </article>
  );
}

/** Interviews the assessor can no longer evaluate, submitted or ended. */
function Past({ assignments }: { assignments: Assignment[] }) {
  return (
    <ul className="grid gap-3 text-sm">
      {assignments.map(({ interview, evaluation }) => (
        <li key={interview.id}>
          <strong>
            {interview.skill} ·{" "}
            {interview.application.source_id ?? "Application"}
          </strong>
          <span className="campaign-candidate">
            {interview.campaign.title} · {interview.campaign.reference}
          </span>
          {evaluation?.submitted_at ? (
            <>
              Submitted {date.format(new Date(evaluation.submitted_at))} ·{" "}
              <Link
                className="interview-link"
                href={evaluationPath(interview.id)}
              >
                View report
              </Link>
            </>
          ) : (
            "Assignment ended without a report"
          )}
        </li>
      ))}
    </ul>
  );
}

/** The assessor's own confirmed interviews. Proposals never appear here. */
export default function Assignments({
  title,
  empty,
  note,
  assignments,
}: {
  title: string;
  empty: string;
  note: string;
  assignments: Assignment[] | null;
}) {
  const pending = assignments?.filter((a) => a.can_evaluate) ?? [];
  const past = assignments?.filter((a) => !a.can_evaluate) ?? [];
  return (
    <div className="work interviews">
      <h1>{title}</h1>
      <p className="campaign-meta">
        <Link className="interview-link" href="/workspace/interviews/expertise">
          Keep your expertise and availability up to date
        </Link>{" "}
        so the coordinator can invite you for the right skills.
      </p>
      {!assignments ? (
        <p role="alert">
          Your interviews could not be loaded. Refresh to try again.
        </p>
      ) : !assignments.length ? (
        <EmptyState title={empty}>{note}</EmptyState>
      ) : (
        <>
          <section aria-labelledby="pending-evaluations">
            <h2 id="pending-evaluations">
              Pending evaluations ({pending.length})
            </h2>
            {pending.length ? (
              pending.map((a) => <Card key={a.interview.id} assignment={a} />)
            ) : (
              <p className="interview-empty">Nothing is left to evaluate.</p>
            )}
          </section>
          {!!past.length && (
            <section aria-labelledby="past-assignments">
              <h2 id="past-assignments" className="mb-3">
                Past assignments
              </h2>
              <Past assignments={past} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
