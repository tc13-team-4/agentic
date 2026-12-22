import { useState } from "react";
import { ChevronRight, Clock3, Search } from "lucide-react";
import { EmptyState } from "@doxa/ui";
import { Time } from "../staffing/history";
import type { components } from "@doxa/api-client";
import type { useInbox } from "./use-inbox";

function waiting(since: string) {
  const minutes = Math.floor((Date.now() - Date.parse(since)) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m waiting`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h waiting`;
  return `${Math.floor(minutes / 1440)}d waiting`;
}

export default function InboxList({
  items,
  reload,
  role,
}: { role: string } & ReturnType<typeof useInbox>) {
  const [query, setQuery] = useState("");
  const [delayed, setDelayed] = useState(false);
  const shown = items?.filter(
    (item) =>
      (!delayed || item.reminder) &&
      `${item.job_title} ${item.department}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <div className="work">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-(--line) pb-5">
        <h1>Inbox</h1>
        <p className="text-sm" role="status">
          {items && `${items.length} pending · ${role}`}
        </p>
      </div>
      {items === undefined ? (
        <p className="py-6" role="status">
          Loading actions…
        </p>
      ) : items === null ? (
        <div className="py-6" role="alert">
          Could not load your inbox.{" "}
          <button className="text-(--accent) underline" onClick={reload}>
            Try again
          </button>
        </div>
      ) : items.length === 0 ? (
        <EmptyState title="No pending actions">
          New work for your role will appear here.
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap gap-4 items-center py-5">
            <div className="flex items-center border border-(--control) rounded-lg px-3 gap-2 w-full sm:w-80 text-(--muted) focus-within:outline-2 focus-within:outline-(--focus)">
              <Search size={16} />
              <input
                type="search"
                className="w-full min-w-0 text-sm text-(--ink) h-10 focus:outline-none"
                placeholder="Search title or department"
                aria-label="Search title or department"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="size-4 accent-(--accent)"
                checked={delayed}
                onChange={(e) => setDelayed(e.target.checked)}
              />
              Reminders only
            </label>
          </div>
          {!shown?.length ? (
            <p role="status">No actions match these filters.</p>
          ) : (
            <ul
              aria-label="Pending actions"
              className="border-y border-(--line) divide-y divide-(--line)"
            >
              {shown.map((item) => (
                <Task
                  key={item.inquiry ?? item.request_id + item.action}
                  {...item}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function Task({
  request_id,
  job_title,
  department,
  action,
  revision,
  launch_version,
  since,
  reminder,
  inquiry,
  campaign,
}: components["schemas"]["InboxItem"]) {
  const { label, note, destination } = {
    clarify: {
      label: "Respond to HR",
      note: "Active · HR needs clarification",
      destination: "request",
    },
    posting: {
      label: launch_version ? "Revise posting" : "Prepare posting",
      note: launch_version
        ? `Version ${launch_version} reopened`
        : "Approved · Sourcing plan required",
      destination: "preparation",
    },
    rubric: {
      label: launch_version ? "Revise rubric" : "Finalize rubric",
      note: launch_version
        ? `Version ${launch_version} reopened`
        : "Approved · Scoring guidance required",
      destination: "preparation",
    },
    launch: {
      label: "Review launch",
      note: `Version ${launch_version} · Posting, strategy and rubric`,
      destination: "preparation",
    },
    activate: {
      label: "Activate campaign",
      note: `Version ${launch_version} approved · Record channels used`,
      destination: "preparation",
    },
    review: {
      label: revision > 1 ? "Review resubmission" : "Review request",
      note: revision > 1 ? "Manager replied" : "Awaiting HR decision",
      destination: "request",
    },
    inquiry: {
      label: "Give your opinion",
      note: "The recruiter asks about one application",
      destination: "inquiry",
    },
    no_hire: {
      label: "Approve no-hire",
      note: `Proposal V${revision} · Close without finalists`,
      destination: "closure",
    },
    close: {
      label: "Record closure",
      note: `Proposal V${revision} · Approved by HR and the manager`,
      destination: "closure",
    },
  }[action];
  const href = inquiry
    ? `/workspace/campaigns/inquiries/${inquiry}`
    : campaign
      ? `/workspace/campaigns/${campaign}/closure`
      : `/workspace?${destination}=${request_id}`;

  return (
    <li>
      <a
        href={href}
        className="flex items-center gap-3 py-5 hover:bg-(--wash) group"
      >
        <div className="grid flex-1 min-w-0 gap-3 lg:grid-cols-[1fr_1fr_auto] items-center">
          <div className="wrap-anywhere">
            <strong className="font-semibold">{job_title}</strong>
            <p className="text-sm mt-1">
              {department} · Revision {revision}
            </p>
          </div>
          <div>
            <span className="text-(--accent) font-medium">{label}</span>
            <p className="text-sm mt-1">{note}</p>
          </div>
          <div className="text-sm lg:text-right">
            <div
              className={
                reminder
                  ? "text-(--warning) font-medium flex gap-1.5 items-center lg:justify-end"
                  : "text-(--muted)"
              }
            >
              {reminder && (
                <>
                  <Clock3 size={15} />
                  Reminder ·{" "}
                </>
              )}
              {waiting(since)}
            </div>
            <p className="text-xs mt-1">
              <Time value={since} />
            </p>
          </div>
        </div>
        <ChevronRight
          size={17}
          className="shrink-0 text-(--muted) group-hover:text-(--accent)"
        />
      </a>
    </li>
  );
}
