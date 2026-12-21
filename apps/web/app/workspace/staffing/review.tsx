import { Criteria } from "./grid";
import { Pencil } from "lucide-react";
import { steps, checklist } from "./steps";
import { skillHints, vacancyTotal, type StaffingRequest } from "./schema";

function quantity(count: string | null) {
  return count
    ? count + (count === "1" ? " vacancy" : " vacancies")
    : "Invalid count";
}
export function Review({
  request: r,
  edit,
  intro,
}: {
  request: StaffingRequest;
  /** Omit to show a submitted record without actions or guidance. */
  edit?: (i: number) => void;
  intro?: string;
}) {
  const gaps = checklist(r).map((check) => check.messages);

  const sections = {
    need: [
      ["Job title", r.jobTitle],
      ["Department", r.department],
      ["Hiring justification", r.justification],
      [
        "Target date",
        r.targetDate &&
          new Date(r.targetDate).toLocaleDateString("en-US", {
            dateStyle: "long",
            timeZone: "UTC",
          }),
      ],
      ...r.vacancies.map((row) => [
        row.location || "Location missing",
        quantity(vacancyTotal([row])),
      ]),
      ["Total", quantity(vacancyTotal(r.vacancies))],
    ],
    requirements: [
      ["Responsibilities", r.responsibilities.join("\n")],
      ["Essential skills", r.essential.join("\n")],
      ["Preferred skills", r.preferred.join("\n")],
      ["Trainable skills", r.trainable.join("\n")],
    ],
    grid: [],
  };
  return (
    <section
      aria-label="Request summary"
      className="divide-y divide-(--line) text-sm wrap-anywhere"
    >
      {intro && <p className="pb-4">{intro}</p>}
      {steps.map(({ id, title }, index) => (
        <section key={title} className="py-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold">{title}</h3>
            {edit && (
              <button
                type="button"
                className="quiet"
                aria-label={"Edit " + title.toLowerCase()}
                onClick={() => edit(index)}
              >
                <Pencil size={14} />
                Edit
              </button>
            )}
          </div>
          {edit &&
            id === "requirements" &&
            skillHints(r).map((hint) => (
              <p className="notice" key={hint}>
                {hint}
              </p>
            ))}
          {edit && gaps[index].length > 0 && (
            <ul className="notice">
              {gaps[index].map((gap, i) => (
                <li key={i}>{gap}</li>
              ))}
            </ul>
          )}
          {id === "grid" && <Criteria rows={r.criteria} />}
          {id === "grid" && !edit && !r.criteria.length && (
            <p>No criteria were proposed.</p>
          )}
          <dl className="space-y-2.5">
            {sections[id].map(([label, value], i) => (
              <div className="grid gap-1 sm:grid-cols-[155px_1fr]" key={i}>
                <dt className="text-(--muted)">{label}</dt>
                <dd className="whitespace-pre-wrap">{value || "—"}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </section>
  );
}
