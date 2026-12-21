import type { components } from "@doxa/api-client";
import type { StaffingRequest } from "./schema";
export type Field = components["schemas"]["ReviewField"];
type Entry = components["schemas"]["ReviewEntry"];
export const fields: Record<Field, string> = {
  jobTitle: "Job title",
  department: "Department",
  justification: "Hiring justification",
  targetDate: "Target date",
  vacancies: "Locations and vacancies",
  responsibilities: "Responsibilities",
  essential: "Essential skills",
  preferred: "Preferred skills",
  trainable: "Trainable skills",
  criteria: "Evaluation grid",
};

export function Time({ value }: { value: string }) {
  return (
    <time dateTime={value}>
      {new Date(value).toLocaleString("en-US", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: "Africa/Algiers",
      })}
    </time>
  );
}

function values(r: StaffingRequest, f: Field) {
  if (f === "vacancies")
    return r.vacancies.map((v) => v.location + " × " + v.count);
  if (f === "criteria")
    return r.criteria.map((c) =>
      [
        c.skill,
        c.criterion,
        c.method,
        ...c.anchors.map((a, i) => i + 1 + ". " + (a || "—")),
      ].join("\n"),
    );
  const item = r[f];
  return Array.isArray(item) ? item : [item];
}
export function History({
  entry: e,
  draft,
}: {
  entry: Entry;
  draft?: StaffingRequest;
}) {
  const after = e.after ?? draft;
  const changed = (Object.keys(fields) as Field[]).filter(
    (f) =>
      f === e.field ||
      (after &&
        e.before &&
        JSON.stringify(after[f]) !== JSON.stringify(e.before[f])),
  );
  const status = e.field
    ? e.reply
      ? "Clarification requested · Resolved"
      : "Clarification requested"
    : {
        approve: "Approved",
        deny: "Denied",
        clarify: "Clarification requested",
      }[e.action];
  function changes(r: StaffingRequest, f: Field) {
    const other = r === e.before ? after : e.before;
    const compared = other && values(other, f);
    const rows = values(r, f);
    if (!rows.length) return "None";
    return (
      <ul className="divide-y divide-(--line)">
        {rows.map((text, i) => (
          <li key={i} className="whitespace-pre-wrap py-1">
            {text || "—"}
            {compared && !compared.includes(text) && Array.isArray(r[f]) && (
              <span className="ml-2 text-xs font-medium text-(--accent)">
                {r === e.before ? "Removed" : "Added"}
              </span>
            )}
          </li>
        ))}
      </ul>
    );
  }
  function column(title: string, r: StaffingRequest, n: number) {
    return (
      <section
        aria-label={title + " revision " + n}
        className="bg-(--surface) p-3"
      >
        <strong>
          {title} · Revision {n}
        </strong>
        {changed.map((f) => (
          <div className="mt-2" key={f}>
            <div className="text-xs text-(--muted)">{fields[f]}</div>
            {changes(r, f)}
          </div>
        ))}
      </section>
    );
  }
  return (
    <article className="my-4 border-l-2 border-(--accent) bg-(--wash) p-4 text-sm wrap-anywhere">
      <div className="mb-3 text-xs text-(--muted)">
        Revision {e.revision} · Submitted <Time value={e.submitted_at} />
      </div>
      <strong>
        {status}
        {e.field && " · " + fields[e.field]}
      </strong>
      <div className="my-1 text-xs text-(--muted)">
        {e.author} · HR director · <Time value={e.at} />
      </div>
      <p className="whitespace-pre-wrap">{e.message}</p>
      {e.reply && e.replied_at && (
        <>
          <div className="mt-4 mb-1 text-xs text-(--muted)">
            {e.replied_by} · <Time value={e.replied_at} /> · Revision{" "}
            {e.revision + 1}
          </div>
          <p className="whitespace-pre-wrap">{e.reply}</p>
        </>
      )}
      {e.before && (
        <div className={"mt-3 grid gap-1 " + (after ? "sm:grid-cols-2" : "")}>
          {column("Before", e.before, e.revision)}
          {after && column(e.after ? "After" : "Draft", after, e.revision + 1)}
        </div>
      )}
    </article>
  );
}
