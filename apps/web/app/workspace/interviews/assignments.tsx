import "../campaigns/campaigns.css";
import "./interviews.css";
import type { components } from "@doxa/api-client";
import { EmptyState } from "@doxa/ui";
import Link from "next/link";
import { date, formats, slotLabel } from "./format";

type Assignment = components["schemas"]["Assignment"];

function Card({ assignment }: { assignment: Assignment }) {
  const { interview, criteria, documents, active } = assignment;
  const heading = "interview-" + interview.id;
  return (
    <article className="interview-card" aria-labelledby={heading}>
      <h2 id={heading}>
        {interview.skill} interview ·{" "}
        {interview.application.source_id ?? "Application"}
      </h2>
      <p className="campaign-meta !m-0">
        {interview.campaign.title} · {interview.campaign.reference} · Profile V
        {interview.profile_version}
        {interview.application.candidate &&
          " · " + interview.application.candidate}
      </p>
      <dl>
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
        <dt>Offered slots</dt>
        <dd>
          <ul className="interview-slots">
            {interview.slots.map((slot) => (
              <li key={slot.starts_at}>{slotLabel(slot)}</li>
            ))}
          </ul>
        </dd>
      </dl>
      {!!criteria.length && (
        <section aria-label="Rubric">
          <h3>Rubric</h3>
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
        <h3>Documents</h3>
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
    </article>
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
  return (
    <div className="work">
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
        assignments.map((a) => <Card key={a.interview.id} assignment={a} />)
      )}
    </div>
  );
}
