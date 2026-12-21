import { Pencil } from "lucide-react";
import { steps } from "./steps";
import { vacancyTotal, type StaffingRequest } from "./schema";

function quantity(count: string | null) {
  if (count === null) return "—";
  return count + (count === "1" ? " vacancy" : " vacancies");
}

export function Review({
  request,
  edit,
}: {
  request: StaffingRequest;
  edit: (step: number) => void;
}) {
  const date = new Date(request.targetDate).toLocaleDateString("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  });
  const sections = {
    need: [
      ["Job title", request.jobTitle],
      ["Department", request.department],
      ["Hiring justification", request.justification],
      ["Target date", date],
    ],
    vacancies: [
      ...request.vacancies.map((row) => [row.location, quantity(row.count)]),
      ["Total", quantity(vacancyTotal(request.vacancies))],
    ],
    requirements: [
      ["Responsibilities", request.responsibilities],
      ["Essential skills", request.essential],
      ["Preferred skills", request.preferred],
      ["Trainable skills", request.trainable],
    ],
  };
  return (
    <section aria-label="Request summary" className="divide-y divide-(--line)">
      {steps.map(({ id, title, Icon }, index) => (
        <section key={id} className="py-4 last:pb-0 first:pt-0">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-semibold tracking-tight">
              <Icon size={17} className="text-(--muted)" />
              {title}
            </h3>
            <button
              type="button"
              aria-label={"Edit " + title.toLowerCase()}
              onClick={() => edit(index)}
              className="flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-(--accent) hover:bg-indigo-50"
            >
              <Pencil size={14} /> Edit
            </button>
          </div>
          <dl className="space-y-2.5 text-sm wrap-anywhere">
            {sections[id].map(([label, value], i) => (
              <div
                key={i}
                className={
                  "grid gap-0.5 sm:grid-cols-[175px_1fr] sm:gap-6 " +
                  (id === "vacancies" ? "grid-cols-2 last:font-semibold" : "")
                }
              >
                <dt className="text-(--muted)">{label}</dt>
                <dd className="whitespace-pre-wrap">
                  {value || "None specified"}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </section>
  );
}
