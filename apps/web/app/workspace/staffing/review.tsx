import { Criteria } from "./grid";
import { fields, type Field } from "./history";
import { Pencil, MessageSquarePlus } from "lucide-react";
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
  ask,
}: {
  request: StaffingRequest;
  /** Omit to show a submitted record without actions or guidance. */
  edit?: (i: number) => void;
  intro?: string;
  ask?: (field: Field) => void;
}) {
  const gaps = checklist(r).map((check) => check.messages);

  type SummaryRow = [string, string, Field?];
  const sections: Record<string, SummaryRow[]> = {
    need: [
      ["Job title", r.jobTitle, "jobTitle"],
      ["Department", r.department, "department"],
      ["Hiring justification", r.justification, "justification"],
      [
        "Target date",
        r.targetDate &&
          new Date(r.targetDate).toLocaleDateString("en-US", {
            dateStyle: "long",
            timeZone: "UTC",
          }),
        "targetDate",
      ],
      ...r.vacancies.map((row): SummaryRow => [
        row.location || "Location missing",
        quantity(vacancyTotal([row])),
      ]),
      ["Total", quantity(vacancyTotal(r.vacancies)), "vacancies"],
    ],
    requirements: [
      ["Responsibilities", r.responsibilities.join("\n"), "responsibilities"],
      ["Essential skills", r.essential.join("\n"), "essential"],
      ["Preferred skills", r.preferred.join("\n"), "preferred"],
      ["Trainable skills", r.trainable.join("\n"), "trainable"],
    ],
    grid: [],
  };
  function comment(field: Field) {
    return (
      ask && (
        <button
          className="quiet px-2"
          title={"Ask about " + fields[field]}
          aria-label={"Ask about " + fields[field]}
          onClick={() => ask(field)}
        >
          <MessageSquarePlus size={16} />
        </button>
      )
    );
  }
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
            {id === "grid" && comment("criteria")}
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
            {sections[id].map(([label, value, field], i) => (
              <div
                className="grid gap-1 grid-cols-[1fr_auto] sm:grid-cols-[155px_1fr_auto]"
                key={i}
              >
                <dt className="text-(--muted)">{label}</dt>
                <dd className="whitespace-pre-wrap max-sm:col-start-1">
                  {value || "—"}
                </dd>
                {ask && field && (
                  <div className="max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1">
                    {comment(field)}
                  </div>
                )}
              </div>
            ))}
          </dl>
        </section>
      ))}
    </section>
  );
}
