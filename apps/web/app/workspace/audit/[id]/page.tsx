import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { auditApi, author, campaign, phrase, profile } from "../api";
import { read, record, when } from "../api";
import { Failure, Frame } from "../frame";

export default async function AuditEventPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const api = await auditApi();
  const open = (id: number) =>
    read(api.GET("/v1/audit/events/{id}", { params: { path: { id } } }));
  const result = await open(Number((await params).id));
  const event = "data" in result ? result.data : null;
  // Read separately so the source gets its own access check.
  const source =
    event?.source_event_id != null ? await open(event.source_event_id) : null;
  return (
    <Frame>
      <Link
        className="audit-link mb-6 inline-flex items-center gap-2"
        href="/workspace/audit"
      >
        <ArrowLeft size={16} />
        Audit timeline
      </Link>
      {!event ? (
        <Failure
          status={
            !("status" in result)
              ? 503
              : result.status === 400
                ? 404
                : result.status
          }
        />
      ) : (
        <>
          <h1>{phrase(event.action)}</h1>
          <dl className="audit-details">
            {[
              ["Recorded", when(event) + ", Algiers time"],
              ["Author", author(event)],
              ["Type", phrase(event.category)],
              ["Reason", event.reason ?? "Not recorded"],
              ["Job profile at the time", profile(event)],
              ["Campaign", campaign(event)],
              ["Record", record(event)],
              ["Record revision", event.revision ?? "Not recorded"],
            ].map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
            <div>
              <dt>Source event</dt>
              <dd>
                {source && "data" in source ? (
                  <a
                    className="audit-link"
                    href={"/workspace/audit/" + source.data.id}
                  >
                    {phrase(source.data.action)}, {when(source.data)}
                  </a>
                ) : (
                  "None available"
                )}
              </dd>
            </div>
          </dl>
          <p className="py-6">
            <a
              className="audit-link"
              href={"/workspace/audit?record=" + event.resource_id}
            >
              All events for this record
            </a>
          </p>
        </>
      )}
    </Frame>
  );
}
