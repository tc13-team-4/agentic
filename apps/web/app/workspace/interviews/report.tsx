import "./evaluation.css";
import type { components } from "@doxa/api-client";
import { averageLabel, moment, sessionKinds } from "./format";

type Evaluation = components["schemas"]["Evaluation"];
type Answer = Evaluation["answers"][number];

const ratingLabel = ({ rating, criterion }: Answer) =>
  rating ? `${rating} of 5 · ${criterion.anchors[rating - 1]}` : "N/A";

/** A submitted evaluation, exactly as its assessor wrote it. */
export function EvaluationReport({ evaluation }: { evaluation: Evaluation }) {
  const { kind, interview, submitted_at, exercise_result } = evaluation;
  return (
    <div className="evaluation-report">
      <p>
        <strong>{averageLabel(evaluation)}</strong>
        <span className="campaign-candidate">
          {kind && sessionKinds[kind]} by {interview.assessor.name}
          {submitted_at &&
            `, submitted ${moment.format(new Date(submitted_at))}`}
        </span>
      </p>
      <dl>
        {evaluation.answers.map((answer) => (
          <div key={answer.criterion.id}>
            <dt>{answer.criterion.criterion}</dt>
            <dd>{ratingLabel(answer)}</dd>
            <dd>{answer.observations}</dd>
          </div>
        ))}
        {exercise_result && (
          <div>
            <dt>Exercise result</dt>
            <dd>{exercise_result}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
