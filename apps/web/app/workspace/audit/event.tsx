import Link from "next/link";
import {
  author,
  campaign,
  phrase,
  profile,
  record,
  when,
  type AuditEvent,
} from "./format";

export function Event({
  event,
  note,
}: {
  event: AuditEvent;
  /** A short label, such as why the event stands apart from the others. */
  note?: string;
}) {
  return (
    <li>
      <time dateTime={event.occurred_at}>{when(event)}</time>
      <div>
        <h2>
          <Link
            prefetch={false}
            className="audit-link"
            href={"/workspace/audit/" + event.id}
          >
            {phrase(event.action)}
          </Link>
          {event.superseded_by != null && (
            <span className="audit-badge">Superseded</span>
          )}
          {note && <span className="audit-badge">{note}</span>}
        </h2>
        <div className="audit-meta">
          {record(event)}
          {event.revision && `, revision ${event.revision}`} · {campaign(event)}
        </div>
        <div className="audit-meta">
          {phrase(event.category)} · {author(event)} · Job profile:{" "}
          {profile(event)}
        </div>
        <p className="audit-reason mt-2">
          {event.reason ?? "No reason recorded"}
        </p>
        {event.superseded_by != null && (
          <Link
            prefetch={false}
            className="audit-link text-sm"
            href={"/workspace/audit/" + event.superseded_by}
          >
            See the decision that replaced it
          </Link>
        )}
      </div>
    </li>
  );
}
