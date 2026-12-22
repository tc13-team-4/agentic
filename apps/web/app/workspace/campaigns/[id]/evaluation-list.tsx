import type { components } from "@doxa/api-client";
import Link from "next/link";

type Evaluation = components["schemas"]["Evaluation"];

/** The submitted evaluations of the open application, one line per skill. */
export function EvaluationList({
  application,
  evaluations,
}: {
  application: string;
  evaluations: Evaluation[];
}) {
  if (!evaluations.length) return null;
  return (
    <section aria-label="Evaluations" className="grid gap-2">
      <h3 className="font-medium">Evaluations</h3>
      <dl className="campaign-facts">
        {evaluations.map(({ interview, mean }) => (
          <div key={interview.id} className="contents">
            <dt>{interview.skill}</dt>
            <dd>{mean == null ? "No average" : `${mean} of 5`}</dd>
          </div>
        ))}
      </dl>
      <Link
        className="audit-link"
        href={"/workspace/campaigns/evaluations/" + application}
      >
        Read the evaluations
      </Link>
    </section>
  );
}
