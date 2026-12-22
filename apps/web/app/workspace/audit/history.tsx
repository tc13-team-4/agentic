import "./audit.css";
import { EmptyState } from "@doxa/ui";
import Link from "next/link";
import { Event } from "./event";
import { period, record, when, type AuditEvent } from "./format";
import type { History } from "./load";

const localDay = new Intl.DateTimeFormat("en-CA", {
  dateStyle: "short",
  timeZone: "Africa/Algiers",
});
const isDecision = ({ category }: AuditEvent) =>
  ["decision", "version", "confirmation"].includes(category);

function coverage(events: AuditEvent[]) {
  const missing = (label: string, test: (event: AuditEvent) => boolean) => {
    const count = events.filter(test).length;
    return count ? [`${label} not recorded for ${count}`] : [];
  };
  const gaps = [
    ...missing("author", (event) => !event.actor_role),
    ...missing("job profile", (event) => event.profile === "not_recorded"),
    ...missing("reason", (event) => isDecision(event) && !event.reason),
  ];
  const total = `${events.length} ${events.length === 1 ? "entry" : "entries"}`;
  return gaps.length
    ? `${total}. Gaps: ${gaps.join(", ")}.`
    : `${total}, with no missing author, job profile or reason.`;
}

/** The same read-only answer on the history page and in the assistant. */
export function CampaignHistory({
  history: { query, campaign, events: loaded },
}: {
  history: History;
}) {
  const { from, to, view } = query;
  const span = from && to ? period(from, to) : null;
  const only = view === "decisions";
  const events = only ? loaded.filter(isDecision) : loaded;
  const others = loaded.length - events.length;
  const outcomes = events.filter(
    (event) =>
      event.action === "outcome.recorded" && event.superseded_by == null,
  );
  const outside = ({ occurred_at }: AuditEvent) => {
    const day = localDay.format(new Date(occurred_at));
    return !only && from && to && (day < from || day > to);
  };
  return (
    <div className="audit-history">
      <dl className="audit-details">
        <div>
          <dt>Campaign</dt>
          <dd>
            {campaign.title} ({campaign.reference}),{" "}
            {campaign.location ?? "location not recorded"}
          </dd>
        </div>
        <div>
          <dt>Showing</dt>
          <dd>
            {only
              ? `Only decisions recorded in ${span}`
              : campaign.first_on && campaign.last_on
                ? `Full history, ${period(campaign.first_on, campaign.last_on)}`
                : "Full history"}
          </dd>
        </div>
        <div>
          <dt>Outcome</dt>
          <dd>
            {outcomes.length === 0
              ? only
                ? `None recorded in ${span}`
                : "None recorded"
              : outcomes.map((event) => (
                  <p key={event.id}>
                    <Link
                      prefetch={false}
                      className="audit-link"
                      href={"/workspace/audit/" + event.id}
                    >
                      {record(event)}, {when(event)}
                    </Link>
                    . {event.reason ?? "No reason recorded"}
                  </p>
                ))}
          </dd>
        </div>
        <div>
          <dt>Coverage</dt>
          <dd>
            {coverage(events)}{" "}
            {others > 0 && (
              <>
                {others} other {others === 1 ? "event" : "events"} in {span}{" "}
                {others === 1 ? "is" : "are"} not{" "}
                {others === 1 ? "a decision" : "decisions"}.{" "}
                <Link
                  prefetch={false}
                  className="audit-link"
                  href={
                    "/workspace/audit?" +
                    new URLSearchParams({
                      campaign: campaign.id,
                      from: from!,
                      to: to!,
                    })
                  }
                >
                  See all events
                </Link>
              </>
            )}
          </dd>
        </div>
      </dl>
      {events.length === 0 ? (
        <EmptyState title={only ? "No decisions recorded" : "No events yet"}>
          {only
            ? `This campaign has no recorded decision in ${span}.`
            : "Nothing has been recorded for this campaign."}
        </EmptyState>
      ) : (
        <>
          <p className="pt-5 text-sm">Oldest first, in Algiers time.</p>
          <ol className="audit-events" aria-label="Campaign history">
            {events.map((event) => (
              <Event
                key={event.id}
                event={event}
                note={outside(event) ? `Outside ${span}` : undefined}
              />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
