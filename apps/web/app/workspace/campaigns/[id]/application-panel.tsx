import type { components } from "@doxa/api-client";
import { EmptyState } from "@doxa/ui";
import { ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { CitationMarker } from "./evidence-results";
import type { Citation } from "./evidence-search";
import { problems, received, stage } from "./labels";

type Application = components["schemas"]["Application"];
type Document = components["schemas"]["Document"];

const documentUrl = (application: string, document: string) =>
  `/workspace/documents/${application}/${document}`;

/** The document shown first: the one in the URL, else a stored CV, else any. */
export function shownDocument(application: Application, wanted?: string) {
  const { documents } = application;
  return (
    documents.find((d) => d.id === wanted) ??
    documents.find((d) => d.kind === "cv" && d.available) ??
    documents.find((d) => d.available) ??
    documents[0]
  );
}

function Viewer({
  application,
  document,
  citation,
}: {
  application: Application;
  document?: Document;
  citation?: Citation | null;
}) {
  if (!document)
    return (
      <div role="status" className="campaign-viewer-state">
        <EmptyState title="No documents">
          This application was received without any file.
        </EmptyState>
      </div>
    );
  if (!document.available)
    return (
      <div role="status" className="campaign-viewer-state">
        <EmptyState title="File missing">
          {document.name} is listed, but the archive did not contain its file.
        </EmptyState>
      </div>
    );
  const url = documentUrl(application.id, document.id);
  // The browser viewer opens the cited page. The marker shows where it is.
  const cited = citation?.document_id === document.id ? citation : null;
  const src = cited ? `${url}#page=${cited.page}` : url;
  const problem = problems[document.extraction];
  return (
    <>
      <div className="campaign-viewer-bar">
        <span>
          {document.name}
          {document.pages != null &&
            ` · ${document.pages} page${document.pages === 1 ? "" : "s"}`}
          {problem && <span className="campaign-flag">{problem}</span>}
        </span>
        <a href={url} target="_blank" rel="noopener" className="audit-link">
          <ExternalLink size={14} aria-hidden />
          Open in a new tab
        </a>
      </div>
      {cited && <CitationMarker citation={cited} />}
      {/* Served by Axum through the authenticated document route only. */}
      <iframe key={src} src={src} title={"PDF " + document.name} />
    </>
  );
}

/**
 * One application with its PDF, facts and documents. `children` is where
 * review actions go, below the documents.
 */
export function ApplicationPanel({
  application,
  position,
  total,
  document,
  previous,
  next,
  close,
  select,
  citation,
  children,
}: {
  application: Application;
  position: number;
  total: number;
  document?: Document;
  previous?: string;
  next?: string;
  close: string;
  select: (document: string) => string;
  /** A cited passage of this application, shown over its document. */
  citation?: Citation | null;
  children?: ReactNode;
}) {
  const name = application.source_id ?? "Application";
  return (
    <section className="campaign-panel" aria-label={"Application " + name}>
      <div className="campaign-viewer">
        <Viewer
          application={application}
          document={document}
          citation={citation}
        />
      </div>
      <div className="campaign-details">
        <nav className="campaign-steps" aria-label="Applications">
          {previous ? (
            <Link href={previous} className="audit-link">
              <ChevronLeft size={16} aria-hidden />
              Previous
            </Link>
          ) : (
            <span aria-disabled="true">
              <ChevronLeft size={16} aria-hidden />
              Previous
            </span>
          )}
          <span>
            {position} of {total}
          </span>
          {next ? (
            <Link href={next} className="audit-link">
              Next
              <ChevronRight size={16} aria-hidden />
            </Link>
          ) : (
            <span aria-disabled="true">
              Next
              <ChevronRight size={16} aria-hidden />
            </span>
          )}
        </nav>
        <div className="campaign-title">
          <h2>{name}</h2>
          <Link href={close} title="Close" aria-label="Close application">
            <X size={18} />
          </Link>
        </div>
        {application.candidate && (
          <p className="campaign-candidate">{application.candidate}</p>
        )}
        <dl className="campaign-facts">
          <dt>Stage</dt>
          <dd>{stage(application.status)}</dd>
          <dt>Profile version</dt>
          <dd>V{application.profile_version}</dd>
          <dt>Received</dt>
          <dd>{received.format(new Date(application.received_at))}</dd>
          <dt>Documents</dt>
          <dd>
            {application.incomplete ? (
              <span className="campaign-flag">Incomplete</span>
            ) : (
              "Complete"
            )}
          </dd>
        </dl>
        <ul className="campaign-files" aria-label="Documents">
          {application.documents.map((d) => (
            <li key={d.id}>
              <Link
                href={select(d.id)}
                aria-current={d.id === document?.id ? "true" : undefined}
              >
                {d.name}
              </Link>
              {problems[d.extraction] && (
                <span className="campaign-flag">{problems[d.extraction]}</span>
              )}
            </li>
          ))}
        </ul>
        {children}
      </div>
    </section>
  );
}

/** The selection in the URL is not in this campaign or not under these filters. */
export function UnavailableApplication({ close }: { close: string }) {
  return (
    <section className="campaign-panel" aria-label="Application">
      <div role="status" className="campaign-viewer-state">
        <EmptyState title="Application not available">
          It is not in this campaign, you cannot open it, or it does not match
          the current filters.{" "}
          <Link href={close} className="audit-link">
            Close it
          </Link>
        </EmptyState>
      </div>
    </section>
  );
}
