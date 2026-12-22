import type { components } from "@doxa/api-client";
import { Field, Input, Textarea } from "@doxa/ui";
import type { StaffingRequest } from "../staffing/schema";

export type Posting = components["schemas"]["Posting"];
const channels: components["schemas"]["Channel"][] = [
  "Internal",
  "Job boards",
  "Professional networks",
  "Specialized recruitment firm",
];
const fields = {
  title: "Job title",
  description: "Job description",
  responsibilities: "Responsibilities",
  essential: "Essential qualifications",
  preferred: "Preferred qualifications",
  terms: "Employment terms",
  documents: "Required documents",
  instructions: "Application instructions",
} as const;
type Key = keyof typeof fields;
export function startPosting(r: StaffingRequest): Posting {
  return {
    title: r.jobTitle,
    description: "",
    responsibilities: r.responsibilities,
    essential: r.essential,
    preferred: r.preferred,
    terms: "",
    documents: ["Resume"],
    instructions: "",
    channels: [],
    notes: "",
  };
}
export function Sites({ request }: { request: StaffingRequest }) {
  return (
    <p className="text-sm">
      {request.vacancies.map((v) => v.location + " × " + v.count).join(" · ")}
    </p>
  );
}
export function PostingEditor({
  posting: p,
  change,
}: {
  posting: Posting;
  change: (p: Posting) => void;
}) {
  return (
    <div className="space-y-6">
      <section className="grid min-w-0 gap-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <h2 className="font-semibold">Posting details</h2>
          <p className="mt-1 text-sm text-(--muted)">
            Edit the copy below. Locations and vacancy counts stay as approved.
            Enter each duty, qualification and document on a separate line.
          </p>
        </div>
        {(Object.keys(fields) as Key[]).map((name) => {
          const value = p[name];
          const props = {
            id: name,
            value: Array.isArray(value) ? value.join("\n") : value,
            onChange: (
              e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
            ) => {
              const text = e.target.value;
              change({
                ...p,
                [name]: Array.isArray(value)
                  ? text
                    ? text.split("\n")
                    : []
                  : text,
              });
            },
          };
          return (
            <div
              key={name}
              className={
                [
                  "title",
                  "description",
                  "responsibilities",
                  "instructions",
                ].includes(name)
                  ? "sm:col-span-2"
                  : ""
              }
            >
              <Field
                id={name}
                label={fields[name]}
                optional={name === "preferred"}
              >
                {name === "title" ? (
                  <Input {...props} />
                ) : (
                  <Textarea rows={name === "description" ? 4 : 2} {...props} />
                )}
              </Field>
            </div>
          );
        })}
      </section>
      <section className="space-y-4 border-t border-(--line) pt-5">
        <div>
          <h2 className="font-semibold">Sourcing strategy</h2>
          <p className="mt-1 text-sm text-(--muted)">
            Select one or more channels and explain each choice to HR.
          </p>
        </div>
        {channels.map((channel, index) => {
          const source = p.channels.find((c) => c.channel === channel);
          return (
            <div key={channel} className="space-y-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4 accent-(--accent)"
                  checked={!!source}
                  onChange={(e) =>
                    change({
                      ...p,
                      channels: e.target.checked
                        ? [...p.channels, { channel, reason: "" }]
                        : p.channels.filter((c) => c.channel !== channel),
                    })
                  }
                />
                {channel}
              </label>
              {source && (
                <Field id={"reason" + index} label={"Reason for " + channel}>
                  <Textarea
                    id={"reason" + index}
                    rows={2}
                    value={source.reason}
                    onChange={(e) =>
                      change({
                        ...p,
                        channels: p.channels.map((c) =>
                          c === source
                            ? { channel, reason: e.target.value }
                            : c,
                        ),
                      })
                    }
                  />
                </Field>
              )}
            </div>
          );
        })}
        <Field id="notes" label="Strategy notes" optional>
          <Textarea
            id="notes"
            rows={2}
            value={p.notes}
            onChange={(e) => change({ ...p, notes: e.target.value })}
          />
        </Field>
      </section>
    </div>
  );
}
export function PostingPreview({
  posting: p,
  request,
}: {
  posting: Posting;
  request: StaffingRequest;
}) {
  return (
    <article className="space-y-5 text-sm whitespace-pre-wrap">
      <div>
        <h2 className="text-lg font-semibold">
          {p.title || "Job title missing"}
        </h2>
        <Sites request={request} />
      </div>
      {(Object.keys(fields) as Key[])
        .filter(
          (k) => k !== "title" && (k !== "preferred" || p.preferred.length),
        )
        .map((k) => {
          const value = p[k];
          return (
            <section key={k}>
              <h3 className="mb-1 font-semibold">{fields[k]}</h3>
              {!value.length ? (
                "Missing"
              ) : Array.isArray(value) ? (
                <ul className="list-disc pl-5">
                  {value.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              ) : (
                value
              )}
            </section>
          );
        })}
      <section className="space-y-3 border-t border-(--line) pt-4">
        <h3 className="font-semibold">Sourcing strategy · Internal only</h3>
        {!p.channels.length && <p>No channels selected</p>}
        {p.channels.map((c) => (
          <div key={c.channel}>
            <strong className="font-medium">{c.channel}</strong>
            <p>{c.reason || "Reason missing"}</p>
          </div>
        ))}
        {p.notes && <p>{p.notes}</p>}
      </section>
    </article>
  );
}
