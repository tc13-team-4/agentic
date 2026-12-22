import "./evidence.css";
import { EmptyState, Field, Input } from "@doxa/ui";
import { FileSearch } from "lucide-react";
import Link from "next/link";
import {
  searchEvidence,
  type Citation,
  type Evidence,
  type Results,
} from "./evidence-search";
import type { ReviewState } from "./state";

type Section = Citation["section"];
type Finding = Results["findings"][number];

export const sections: Record<Section, string> = {
  experience: "Work experience",
  training: "Training",
  projects: "Separate projects",
  skills: "Declared skills",
  other: "Other",
};

const assessments: Record<Finding["assessment"], string> = {
  together:
    "Every keyword appears in one passage. Check how they relate before relying on it.",
  separate:
    "Every keyword appears, but in separate passages. A combined use is not established.",
  partial: "Some keywords are missing from this CV.",
  similar:
    "No keyword appears. These passages are only similar in meaning: verify them.",
};

const summaries: Record<Evidence["summary_status"], string> = {
  ready: "",
  empty: "",
  off: "The summary is switched off. The cited passages come from local search.",
  not_configured:
    "The summary is unavailable: no model is configured. The cited passages come from local search.",
  unavailable:
    "The summary is unavailable right now. The cited passages come from local search.",
};

const support = {
  direct: "Stated in one passage",
  partial: "Partly supported",
  unconfirmed: "Not established",
};

const kept = [
  "view",
  "q",
  "status",
  "version",
  "incomplete",
  "sort",
  "order",
  "open",
];

/** "listed skill only" when a keyword appears in a single kind of section. */
function only(sectionsFound: Section[]) {
  if (sectionsFound.length !== 1) return "";
  return {
    skills: "listed skill only",
    training: "training only",
    projects: "project only",
    experience: "",
    other: "",
  }[sectionsFound[0]];
}

function Form({
  state,
  application,
}: {
  state: ReviewState;
  application?: string;
}) {
  return (
    <form className="evidence-form" aria-label="Search CV evidence">
      {kept.map((key) => {
        const value = state[key as keyof ReviewState];
        return value === undefined ? null : (
          <input key={key} type="hidden" name={key} value={String(value)} />
        );
      })}
      <Field id="ask" label="Ask the CVs">
        <Input
          id="ask"
          name="ask"
          type="search"
          maxLength={500}
          required
          placeholder="Which CVs mention Power BI and banking?"
          defaultValue={state.ask}
        />
      </Field>
      <Field id="kw" label="Exact keywords (optional, comma separated)">
        <Input
          id="kw"
          name="kw"
          maxLength={200}
          placeholder="Power BI, banking"
          defaultValue={state.kw}
        />
      </Field>
      {application && (
        <Field id="in" label="Search in">
          <select id="in" name="in" defaultValue={state.in ?? "campaign"}>
            <option value="campaign">This campaign</option>
            <option value="application">This application only</option>
          </select>
        </Field>
      )}
      <div>
        <button className="request-action">Search</button>
      </div>
    </form>
  );
}

function Counts({ results }: { results: Results }) {
  const { scope } = results;
  return (
    <div className="evidence-counts" aria-label="Exact counts">
      <p>
        Exact counts over the {scope.documents} CVs you can open here:{" "}
        {scope.indexed} indexed
        {scope.not_indexed > 0 && `, ${scope.not_indexed} not indexed`}
        {scope.withheld > 0 &&
          `, ${scope.withheld} passages withheld for review after redaction`}
        .
      </p>
      {results.keywords.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Keyword</th>
              <th scope="col">CVs</th>
            </tr>
          </thead>
          <tbody>
            {results.counts.map((c) => (
              <tr key={c.keyword}>
                <td>{c.keyword}</td>
                <td>{c.documents}</td>
              </tr>
            ))}
            {results.keywords.length > 1 && (
              <tr>
                <td>All keywords in the same CV</td>
                <td>{results.all_keywords}</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      <p className="evidence-limit">
        Citations show at most 12 passages and 3 per CV, so they never prove a
        total. Use the counts above. A CV that mentions two keywords does not
        show they were used together.
      </p>
    </div>
  );
}

export async function EvidenceSearch({
  campaign,
  state,
  to,
  application,
}: {
  campaign: string;
  state: ReviewState;
  to: (change: Partial<ReviewState>) => string;
  /** The open application, which can be searched alone. */
  application?: string;
}) {
  const question = state.ask;
  const keywords = (state.kw ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean)
    .slice(0, 6);
  const only1 = state.in === "application" ? application : undefined;
  const outcome = question
    ? await searchEvidence(campaign, question, keywords, only1)
    : null;
  return (
    <section className="evidence" aria-label="CV evidence">
      <h2>
        <FileSearch size={18} aria-hidden /> CV evidence
      </h2>
      <Form state={state} application={application} />
      {outcome &&
        ("status" in outcome ? (
          <div role="alert" className="evidence-problem">
            {outcome.status === 404
              ? "There is nothing you can search here."
              : outcome.status === 403
                ? "Your role cannot search CVs."
                : outcome.status === 400
                  ? "Shorten the question to 500 characters or fewer."
                  : "Search is unavailable. Try again later."}
          </div>
        ) : (
          <Answer evidence={outcome.evidence} to={to} />
        ))}
    </section>
  );
}

function Answer({
  evidence,
  to,
}: {
  evidence: Evidence;
  to: (change: Partial<ReviewState>) => string;
}) {
  const { results } = evidence;
  const number = new Map(results.citations.map((c, i) => [c.id, i + 1]));
  const cite = (c: Citation) =>
    to({
      view: "split",
      open: c.application_id,
      doc: c.document_id,
      cite: c.id,
    });
  return (
    <div className="evidence-answer" role="status">
      {(evidence.semantic !== "ready" || !results.semantic) && (
        <p className="evidence-note">
          Similarity search is unavailable, so only exact keywords were matched.
        </p>
      )}
      {summaries[evidence.summary_status] && (
        <p className="evidence-note">{summaries[evidence.summary_status]}</p>
      )}
      {evidence.summary.length > 0 && (
        <div className="evidence-summary" aria-label="Summary">
          <h3>Summary from the cited passages</h3>
          <ul>
            {evidence.summary.map((point, i) => (
              <li key={i}>
                <span className={"evidence-support is-" + point.support}>
                  {support[point.support]}
                </span>{" "}
                {point.text}{" "}
                {point.citations.map((id) => (
                  <a key={id} href={"#citation-" + id}>
                    [{number.get(id)}]
                  </a>
                ))}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Counts results={results} />
      {!results.citations.length ? (
        <EmptyState title="No supporting evidence">
          No passage you can open matches this question.
        </EmptyState>
      ) : (
        <>
          <h3>By CV</h3>
          <ul className="evidence-findings">
            {results.findings.map((f) => (
              <li key={f.document_id}>
                <strong>{f.source_id ?? "Application"}</strong>{" "}
                {assessments[f.assessment]}
                {f.found.length > 0 && (
                  <ul>
                    {f.found.map((k) => (
                      <li key={k.keyword}>
                        {k.keyword}:{" "}
                        {k.sections.map((s) => sections[s]).join(", ")} · page
                        {k.pages.length > 1 ? "s" : ""} {k.pages.join(", ")}
                        {only(k.sections) && (
                          <span className="campaign-flag">
                            {only(k.sections)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {f.missing.length > 0 && (
                  <p className="evidence-missing">
                    Missing: {f.missing.join(", ")}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {(Object.keys(sections) as Section[]).map((section) => {
            const shown = results.citations.filter(
              (c) => c.section === section,
            );
            return shown.length ? (
              <div key={section} className="evidence-section">
                <h3>{sections[section]}</h3>
                <ol>
                  {shown.map((c) => (
                    <li key={c.id} id={"citation-" + c.id}>
                      <Link href={cite(c)} className="audit-link">
                        [{number.get(c.id)}] {c.source_id ?? "Application"} ·
                        page {c.page}
                      </Link>
                      {c.keywords.map((k) => (
                        <span key={k} className="evidence-keyword">
                          {k}
                        </span>
                      ))}
                      {c.semantic && !c.keywords.length && (
                        <span className="campaign-flag">
                          Similar in meaning only
                        </span>
                      )}
                      <blockquote>{c.text}</blockquote>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null;
          })}
        </>
      )}
    </div>
  );
}

/** The cited passage over the viewer: its page, its place on the page and its text. */
export function CitationMarker({ citation }: { citation: Citation }) {
  const boxes = citation.boxes as number[][];
  return (
    <div className="evidence-marker" role="note" aria-label="Cited passage">
      <svg
        viewBox={`0 0 ${citation.page_width} ${citation.page_height}`}
        role="img"
        aria-label={`Highlighted area on page ${citation.page}`}
      >
        <rect
          width={citation.page_width}
          height={citation.page_height}
          className="evidence-page"
        />
        {boxes.map(([x0, y0, x1, y1], i) => (
          <rect
            key={i}
            x={x0}
            y={y0}
            width={x1 - x0}
            height={y1 - y0}
            className="evidence-box"
          />
        ))}
      </svg>
      <div>
        <strong>
          Cited passage · page {citation.page} · {sections[citation.section]}
        </strong>
        <blockquote>{citation.text}</blockquote>
      </div>
    </div>
  );
}
