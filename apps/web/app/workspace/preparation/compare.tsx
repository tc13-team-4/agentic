import type { components } from "@doxa/api-client";
import { useState } from "react";
import { Time } from "../staffing/history";

type Version = components["schemas"]["LaunchVersion"];
type Posting = components["schemas"]["Posting"];
type Criterion = components["schemas"]["Criterion"];

/** One changed field. An empty side reads as "None". */
type Change = { field: string; before: string; after: string };

const fields: [keyof Posting, string][] = [
  ["title", "Job title"],
  ["description", "Job description"],
  ["responsibilities", "Responsibilities"],
  ["essential", "Essential qualifications"],
  ["preferred", "Preferred qualifications"],
  ["terms", "Employment terms"],
  ["documents", "Required documents"],
  ["instructions", "Application instructions"],
  ["notes", "Notes for HR"],
];

const text = (value: unknown) =>
  Array.isArray(value) ? value.join("\n") : String(value ?? "");

function push(out: Change[], field: string, before: string, after: string) {
  if (before !== after) out.push({ field, before, after });
}

/** Field-level differences between two postings, channels included. */
function postingChanges(a: Posting, b: Posting): Change[] {
  const out: Change[] = [];
  for (const [key, label] of fields)
    push(out, label, text(a[key]), text(b[key]));
  const reasons = (p: Posting) =>
    new Map(p.channels.map((c) => [c.channel, c.reason]));
  const [from, to] = [reasons(a), reasons(b)];
  for (const channel of new Set([...from.keys(), ...to.keys()]))
    push(
      out,
      "Channel · " + channel,
      from.get(channel) ?? "",
      to.get(channel) ?? "",
    );
  return out;
}

/** Criteria are matched by skill, which is unique within a rubric. */
function rubricChanges(a: Criterion[], b: Criterion[]): Change[] {
  const out: Change[] = [];
  const bySkill = (rows: Criterion[]) => new Map(rows.map((r) => [r.skill, r]));
  const [from, to] = [bySkill(a), bySkill(b)];
  for (const skill of new Set([...from.keys(), ...to.keys()])) {
    const [x, y] = [from.get(skill), to.get(skill)];
    if (!x || !y) {
      const row = (x ?? y)!;
      const summary = `${row.criterion} (${row.method})`;
      push(out, skill + " · Criterion", x ? summary : "", y ? summary : "");
      continue;
    }
    push(out, skill + " · Criterion", x.criterion, y.criterion);
    push(out, skill + " · Method", x.method, y.method);
    x.anchors.forEach((anchor, i) =>
      push(out, `${skill} · Score ${i + 1}`, anchor, y.anchors[i] ?? ""),
    );
  }
  return out;
}

/** The latest version against the approved version before it, if any. */
function defaultPair(versions: Version[]): [number, number] {
  const [latest, ...older] = versions;
  const base =
    older.find((v) => v.decision?.outcome === "approved") ?? older[0];
  return [base.revision, latest.revision];
}

function Changes({ title, changes }: { title: string; changes: Change[] }) {
  return (
    <section aria-label={title} className="min-w-0 space-y-2">
      <h3 className="font-semibold">{title}</h3>
      {changes.length ? (
        <dl className="divide-y divide-(--line) border-y border-(--line)">
          {changes.map((c) => (
            <div
              key={c.field}
              className="grid gap-x-4 gap-y-1 py-2 sm:grid-cols-[minmax(120px,1fr)_2fr_2fr]"
            >
              <dt className="font-medium">{c.field}</dt>
              <dd className="whitespace-pre-wrap wrap-anywhere text-(--muted)">
                <span className="sr-only">Before: </span>
                {c.before ? <del>{c.before}</del> : "None"}
              </dd>
              <dd className="whitespace-pre-wrap wrap-anywhere">
                <span className="sr-only">After: </span>
                {c.after || "None"}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-(--muted)">No changes.</p>
      )}
    </section>
  );
}

function Said({ children }: { children: string }) {
  return (
    <span className="block whitespace-pre-wrap wrap-anywhere text-(--muted)">
      {children}
    </span>
  );
}

function Record({ v }: { v: Version }) {
  return (
    <div
      aria-label={"Version " + v.revision}
      role="group"
      className="min-w-0 space-y-1"
    >
      <h3 className="font-semibold">Version {v.revision}</h3>
      <p>
        Posting by {v.posting_author} · <Time value={v.posting_submitted_at} />
      </p>
      <p>
        Rubric by {v.rubric_author} · <Time value={v.rubric_submitted_at} />
      </p>
      <p>
        {v.decision ? (
          <>
            {v.decision.outcome === "approved"
              ? "Approved"
              : `Returned the ${v.decision.parts.join(" and ")}`}{" "}
            by {v.decision.author} · <Time value={v.decision.at} />
            <Said>{v.decision.reason}</Said>
          </>
        ) : (
          "Awaiting HR review"
        )}
      </p>
      {v.revisions.map((r) => (
        <p key={r.part}>
          Reopened the {r.part} by {r.author} · <Time value={r.at} />
          <Said>{r.reason}</Said>
        </p>
      ))}
    </div>
  );
}

/**
 * Compares two submitted versions from the data already loaded, so reading
 * changes no record and never flags an application for another review.
 * Application, shortlist and outcome counts per version are not shown yet.
 */
export function VersionCompare({ versions }: { versions: Version[] }) {
  const [pair, setPair] = useState<[number, number] | null>(null);
  if (versions.length < 2) return null;
  const [from, to] = pair ?? defaultPair(versions);
  const find = (n: number) => versions.find((v) => v.revision === n)!;
  const [a, b] = [find(from), find(to)];
  const pick = (label: string, i: 0 | 1) => (
    <label className="flex items-center gap-2">
      {label}
      <select
        value={i ? to : from}
        onChange={(e) => {
          const next: [number, number] = [from, to];
          next[i] = Number(e.target.value);
          setPair(next);
        }}
      >
        {versions.map((v) => (
          <option key={v.revision} value={v.revision}>
            Version {v.revision}
          </option>
        ))}
      </select>
    </label>
  );
  const posting = a.posting && b.posting;
  const rubric = a.rubric && b.rubric;
  return (
    <section aria-labelledby="compare" className="space-y-4 text-sm">
      <h2 id="compare" className="text-base font-semibold">
        Compare versions
      </h2>
      <div className="flex flex-wrap gap-3">
        {pick("From", 0)}
        {pick("To", 1)}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Record v={a} />
        <Record v={b} />
      </div>
      {a.posting && b.posting && (
        <Changes
          title="Posting and sourcing strategy"
          changes={postingChanges(a.posting, b.posting)}
        />
      )}
      {a.rubric && b.rubric && (
        <Changes
          title="Evaluation rubric"
          changes={rubricChanges(a.rubric, b.rubric)}
        />
      )}
      {!(posting && rubric) && (
        <p className="text-(--muted)">
          Only HR and each part&apos;s author can compare its contents.
        </p>
      )}
    </section>
  );
}
