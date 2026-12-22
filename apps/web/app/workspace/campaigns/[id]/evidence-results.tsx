import { EmptyState } from "@doxa/ui";
import Link from "next/link";
import type { Citation, Evidence, Results } from "./evidence-search";
import type { ReviewState } from "./state";

type Section = Citation["section"];
type Finding = Results["findings"][number];

export const kindLabels: Record<Section, string> = {
  experience: "Work experience",
  training: "Training",
  projects: "Separate projects",
  skills: "Declared skills",
  other: "Other",
};

const summaries: Record<Evidence["summary_status"], string> = {
  ready: "",
  empty: "",
  off: "The summary is switched off.",
  not_configured: "The summary is unavailable: no model is configured.",
  unavailable: "The summary is unavailable right now.",
};

const support = {
  direct: "Stated",
  partial: "Partly supported",
  unconfirmed: "Not established",
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function Counts({ results }: { results: Results }) {
  const { scope } = results;
  return (
    <div className="evidence-counts" aria-label="Exact counts">
      <p role="status">
        {plural(scope.indexed, "CV")} searched
        {scope.not_indexed > 0 && `, ${scope.not_indexed} not indexed`}
        {scope.withheld > 0 &&
          `, ${plural(scope.withheld, "passage")} withheld for privacy`}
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
                <td>
                  {c.keyword}
                  {c.also.length > 0 && (
                    <span className="evidence-also">
                      {" "}
                      or {c.also.join(", ")}
                    </span>
                  )}
                </td>
                <td>{c.documents}</td>
              </tr>
            ))}
            {results.keywords.length > 1 && (
              <>
                <tr>
                  <td>All in the same CV</td>
                  <td>{results.all_keywords}</td>
                </tr>
                <tr>
                  <td>All in the same job or project</td>
                  <td>{results.combined}</td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Several keywords share one entry of the CV. */
const joined = (finding: Finding) =>
  finding.assessment === "together" && finding.found.length > 1;

function assessment(finding: Finding) {
  if (finding.assessment === "separate")
    return "Found separately. A combined use is not established.";
  if (finding.assessment === "partial")
    return finding.missing.length
      ? `Not found: ${finding.missing.join(", ")}.`
      : "Not all found in the kinds of evidence you chose.";
  return joined(finding) ? "Found in the same job, course or project." : "";
}

/** Where each keyword of an incomplete CV is, so its limits can be judged. */
function Places({ finding, kinds }: { finding: Finding; kinds: Section[] }) {
  return (
    <ul className="evidence-places">
      {finding.found.map((k) => {
        const outside =
          kinds.length > 0 && !k.sections.some((s) => kinds.includes(s));
        return (
          <li key={k.keyword}>
            {k.keyword}: {k.sections.map((s) => kindLabels[s]).join(", ")}, page
            {k.pages.length > 1 ? "s" : ""} {k.pages.join(", ")}
            {outside && " (outside your filters)"}
          </li>
        );
      })}
    </ul>
  );
}

type Numbered = { citation: Citation; number: number };

function FoundIn({
  finding,
  citations,
  kinds,
  cite,
}: {
  finding: Finding;
  citations: Numbered[];
  kinds: Section[];
  cite: (citation: Citation) => string;
}) {
  const name = finding.source_id ?? "Application";
  const note = assessment(finding);
  const incomplete = ["separate", "partial"].includes(finding.assessment);
  return (
    <li>
      <h4>{name}</h4>
      {note && <p className="evidence-assessment">{note}</p>}
      {incomplete && <Places finding={finding} kinds={kinds} />}
      <ol>
        {citations.map(({ citation, number }) => (
          <li key={citation.id} id={"citation-" + citation.id}>
            <Link href={cite(citation)} className="audit-link">
              [{number}] {name}, page {citation.page}
            </Link>{" "}
            <span className="evidence-kind">
              {kindLabels[citation.section]}
              {joined(finding) && !citation.combined && ", another entry"}
            </span>
            <blockquote>{citation.text}</blockquote>
          </li>
        ))}
      </ol>
    </li>
  );
}

export function Answer({
  evidence,
  kinds,
  to,
}: {
  evidence: Evidence;
  kinds: Section[];
  to: (change: Partial<ReviewState>) => string;
}) {
  const { results } = evidence;
  const numbered = results.citations.map((citation, i) => ({
    citation,
    number: i + 1,
  }));
  const number = new Map(numbered.map((n) => [n.citation.id, n.number]));
  const cite = (c: Citation) =>
    to({
      view: "split",
      open: c.application_id,
      doc: c.document_id,
      cite: c.id,
    });
  const similar = results.findings.filter((f) => f.assessment === "similar");
  const groups = [
    { title: "Matching CVs", list: results.findings.filter((f) => f.matches) },
    {
      title: "Partial evidence",
      list: results.findings.filter((f) => !f.matches && !similar.includes(f)),
    },
    { title: "Similar wording only", list: similar },
  ];
  const notes = [
    (evidence.semantic !== "ready" || !results.semantic) &&
      "Only exact keywords were matched: similarity search is unavailable.",
    summaries[evidence.summary_status],
  ].filter(Boolean);
  return (
    <div className="evidence-answer">
      <Counts results={results} />
      {notes.length > 0 && <p className="evidence-note">{notes.join(" ")}</p>}
      {evidence.summary.length > 0 && (
        <div className="evidence-summary" aria-label="Summary">
          <h3>Summary</h3>
          <ul>
            {evidence.summary.map((point, i) => (
              <li key={i}>
                <strong>{support[point.support]}.</strong> {point.text}{" "}
                {point.citations.map((id) => (
                  <a key={id} href={"#citation-" + id} className="audit-link">
                    [{number.get(id)}]
                  </a>
                ))}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!results.citations.length && (
        <EmptyState title="No supporting evidence">
          {results.keywords.length
            ? "No passage matches. Change or clear the filters."
            : "Add a keyword to search for."}
        </EmptyState>
      )}
      {groups.map(
        ({ title, list }) =>
          list.length > 0 && (
            <section key={title} aria-label={title}>
              <h3>{title}</h3>
              <ul className="evidence-findings">
                {list.map((f) => (
                  <FoundIn
                    key={f.document_id}
                    finding={f}
                    citations={numbered.filter(
                      (n) => n.citation.document_id === f.document_id,
                    )}
                    kinds={kinds}
                    cite={cite}
                  />
                ))}
              </ul>
            </section>
          ),
      )}
      {results.citations.length > 0 && (
        <p className="evidence-limit">
          At most 12 passages are shown. The counts cover every CV searched.
        </p>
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
          Cited passage · page {citation.page} · {kindLabels[citation.section]}
        </strong>
        <blockquote>{citation.text}</blockquote>
      </div>
    </div>
  );
}
