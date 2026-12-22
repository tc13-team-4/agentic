import "./candidate.css";
import type { components } from "@doxa/api-client";
import { EmptyState } from "@doxa/ui";
import { Check, FileText } from "lucide-react";
import { InterviewItem } from "./interview";

type Application = components["schemas"]["CandidateApplication"];
type Stage = components["schemas"]["Stage"];

const stages: Record<Stage, string> = {
  received: "Received",
  under_review: "Under review",
  outcome: "Outcome",
};

const outcomes: Record<
  NonNullable<components["schemas"]["Outcome"]>,
  string
> = {
  selected: "Selected",
  not_selected: "Not selected",
  withdrawn: "Withdrawn",
};

const date = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "Africa/Algiers",
});

function status(application: Application) {
  return application.outcome
    ? outcomes[application.outcome]
    : stages[application.stage];
}

function Card({ application }: { application: Application }) {
  const { opening } = application;
  const heading = "application-" + application.id;
  return (
    <article className="candidate-card" aria-labelledby={heading}>
      <header>
        <div>
          <h2 id={heading}>{opening.title}</h2>
          <p>
            {opening.reference}
            {opening.location && " · " + opening.location} · Received{" "}
            {date.format(new Date(application.received_at))}
          </p>
        </div>
        <span className="candidate-status">{status(application)}</span>
      </header>
      <ol className="candidate-timeline" aria-label="Progress">
        {application.timeline.map((step) => (
          <li
            key={step.stage}
            data-state={step.state}
            aria-current={step.state === "current" ? "step" : undefined}
          >
            <span className="candidate-dot" aria-hidden="true">
              {step.state === "done" && <Check size={12} />}
            </span>
            <span>
              <strong>
                {step.stage === "outcome" && application.outcome
                  ? outcomes[application.outcome]
                  : stages[step.stage]}
              </strong>
              <span>
                {step.at
                  ? date.format(new Date(step.at))
                  : step.state === "upcoming"
                    ? "Not yet"
                    : "Date not recorded"}
              </span>
            </span>
          </li>
        ))}
      </ol>
      <section className="candidate-next" aria-label="Next step">
        <h3>Next step</h3>
        <p>{application.next_step}</p>
      </section>
      {!!application.interviews.length && (
        <section aria-label="Interviews">
          <h3>Interviews</h3>
          <ul className="candidate-interviews">
            {application.interviews.map((interview) => (
              <InterviewItem key={interview.id} interview={interview} />
            ))}
          </ul>
        </section>
      )}
      <section aria-label="Documents">
        <h3>Your documents</h3>
        {application.documents.length ? (
          <ul className="candidate-documents">
            {application.documents.map((document) => (
              <li key={document.id}>
                <FileText size={16} aria-hidden="true" />
                {document.available ? (
                  <a
                    href={`/workspace/documents/${application.id}/${document.id}`}
                    target="_blank"
                    rel="noopener"
                  >
                    {document.name}
                  </a>
                ) : (
                  <span>{document.name} (not available)</span>
                )}
                <span className="candidate-kind">
                  {document.kind === "cv" ? "CV" : "Supporting document"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="candidate-muted">No documents on file.</p>
        )}
      </section>
    </article>
  );
}

/** One card per application. Only candidate-facing fields reach this page. */
export default function CandidatePortal({
  title,
  empty,
  note,
  applications,
}: {
  title: string;
  empty: string;
  note: string;
  applications: Application[] | null;
}) {
  return (
    <div className="work">
      <h1>{title}</h1>
      {!applications ? (
        <p role="alert">
          We could not load your applications. Refresh to try again.
        </p>
      ) : !applications.length ? (
        <EmptyState title={empty}>{note}</EmptyState>
      ) : (
        <div className="candidate-cards">
          {applications.map((application) => (
            <Card key={application.id} application={application} />
          ))}
        </div>
      )}
    </div>
  );
}
