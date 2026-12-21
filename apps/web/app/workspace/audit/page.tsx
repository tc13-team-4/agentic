import Link from "next/link";
import { EmptyState, Field, Input } from "@doxa/ui";
import { auditApi, read } from "./api";
import { Event } from "./event";
import { phrase } from "./format";
import { Failure } from "./failure";
import { Frame } from "./frame";

const fields = ["campaign", "actor", "event", "record", "from", "to"] as const;

/** The period only identifies events when both of its ends are set. */
function history({ campaign, from, to }: Record<string, string>) {
  const range = from && to ? "?" + new URLSearchParams({ from, to }) : "";
  return `/workspace/audit/campaigns/${campaign}${range}`;
}

export default async function AuditTimeline({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query: Partial<Record<(typeof fields)[number], string>> = {};
  for (const name of fields) {
    const value = [params[name]].flat()[0]?.trim();
    if (value) query[name] = value;
  }
  const before = [params.before].flat()[0];
  const api = await auditApi();
  const [page, filters] = await Promise.all([
    read(
      api.GET("/v1/audit/events", {
        params: {
          query: { ...query, before: before ? Number(before) : undefined },
        },
      }),
    ),
    read(api.GET("/v1/audit/filters")),
  ]);
  const options = "data" in filters ? filters.data : null;
  const link = (cursor?: number) =>
    "?" +
    new URLSearchParams({
      ...query,
      ...(cursor !== undefined && { before: String(cursor) }),
    });
  return (
    <Frame>
      <h1>Audit timeline</h1>
      {options && (
        <form key={link()} className="audit-filters" aria-label="Filter events">
          <Field id="campaign" label="Campaign">
            <select id="campaign" name="campaign" defaultValue={query.campaign}>
              <option value="">All permitted</option>
              {options.campaigns.map(({ id, title, reference }) => (
                <option key={id} value={id}>
                  {title} ({reference})
                </option>
              ))}
            </select>
          </Field>
          <Field id="actor" label="Author">
            <select id="actor" name="actor" defaultValue={query.actor}>
              <option value="">Anyone</option>
              {options.actors.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name ?? "Name not recorded"}
                </option>
              ))}
            </select>
          </Field>
          <Field id="event" label="Event">
            <select id="event" name="event" defaultValue={query.event}>
              <option value="">All events</option>
              {options.actions.map((action) => (
                <option key={action} value={action}>
                  {phrase(action)}
                </option>
              ))}
            </select>
          </Field>
          <Field id="record" label="Record">
            <Input
              id="record"
              name="record"
              placeholder="Name or ID"
              defaultValue={query.record}
            />
          </Field>
          <Field id="from" label="From">
            <Input
              id="from"
              name="from"
              type="date"
              defaultValue={query.from}
            />
          </Field>
          <Field id="to" label="To">
            <Input id="to" name="to" type="date" defaultValue={query.to} />
          </Field>
          <div>
            <button className="request-action">Apply filters</button>
            <Link className="audit-link" href="/workspace/audit">
              Clear
            </Link>
          </div>
        </form>
      )}
      {!("data" in page) ? (
        <Failure status={page.status} />
      ) : page.data.events.length === 0 ? (
        <EmptyState title="No matching events">
          Change or clear the filters to see other recorded events.
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap justify-between gap-x-6 gap-y-2 pt-5 text-sm">
            <p>Newest first, in Algiers time.</p>
            {query.campaign && (
              <a className="audit-link" href={history(query)}>
                Open campaign history
              </a>
            )}
          </div>
          <ol className="audit-events" aria-label="Recorded events">
            {page.data.events.map((event) => (
              <Event key={event.id} event={event} />
            ))}
          </ol>
          <div className="flex justify-between py-6">
            {before ? (
              <a className="audit-link" href={link()}>
                Newest events
              </a>
            ) : (
              <span />
            )}
            {page.data.next != null && (
              <a className="audit-link" href={link(page.data.next)}>
                Older events
              </a>
            )}
          </div>
        </>
      )}
    </Frame>
  );
}
