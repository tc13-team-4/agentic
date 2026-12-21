"use client";
import "./staffing.css";

import { useState } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { EmptyState } from "@doxa/ui";
import { roles } from "../../roles";
import { useLinkedRequest } from "../use-linked-request";
import { Review } from "./review";
import {
  loadRequest,
  type Result,
  type StaffingRecord,
  type StaffingSummary,
} from "./store";

export const offline = "Doxa is unavailable. Try again shortly.";
/** Treats a failed call to the web server like any other temporary failure. */
export async function attempt(call: Promise<Result>): Promise<Result> {
  return call.catch(() => ({ error: offline }));
}

// A fixed zone keeps the server and browser output identical.
function Time({ value }: { value: string }) {
  return (
    <time dateTime={value}>
      {new Date(value).toLocaleString("en-US", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: "Africa/Algiers",
        timeZoneName: "short",
      })}
    </time>
  );
}

export function RecordList({
  records,
  disabled,
  open,
}: {
  records: StaffingSummary[];
  disabled?: (record: StaffingSummary) => boolean;
  open: (id: string) => void;
}) {
  return (
    <ul className="divide-y divide-(--line)" aria-label="Staffing requests">
      {records.map((record) => (
        <li key={record.id}>
          <button
            className="flex w-full items-center gap-4 py-4 text-left hover:text-(--accent) disabled:cursor-not-allowed disabled:opacity-50"
            disabled={disabled?.(record)}
            onClick={() => open(record.id)}
          >
            <span className="min-w-0 flex-1 wrap-anywhere">
              <strong className="block font-medium">
                {record.job_title.trim() || "Untitled request"}
              </strong>
              <span className="text-sm text-(--muted)">
                {record.department}
                {record.department && " · "}
                {record.submission ? (
                  <>
                    Submitted by {record.submission.submitted_by} ·{" "}
                    <Time value={record.submission.submitted_at} />
                  </>
                ) : (
                  <>
                    Saved <Time value={record.updated_at} />
                  </>
                )}
              </span>
            </span>
            <span className="rounded-md border border-(--line) bg-(--wash) px-2 py-1 text-xs font-medium">
              {record.status === "draft" ? "Draft" : "Submitted"}
            </span>
            <ChevronRight size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function RecordView({
  record,
  close,
}: {
  record: StaffingRecord;
  close: () => void;
}) {
  return (
    <div className="request mx-auto max-w-[800px] px-5 py-6 sm:px-9 sm:py-8">
      <button className="quiet mb-3" onClick={close}>
        <ArrowLeft size={16} />
        Back to requests
      </button>
      <h1 className="wrap-anywhere">{record.content.jobTitle}</h1>
      {record.submission && (
        <p role="status" className="mt-1 mb-6 text-sm">
          Submitted to HR by {record.submission.submitted_by} ·{" "}
          <Time value={record.submission.submitted_at} /> · Revision{" "}
          {record.submission.revision}
        </p>
      )}
      <Review request={record.content} />
    </div>
  );
}

export function SubmittedRequests({
  records,
}: {
  records: StaffingSummary[] | null;
}) {
  const [record, setRecord] = useState<StaffingRecord>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { title, empty, note } = roles.hr;
  async function open(id: string) {
    setBusy(true);
    const result = await attempt(loadRequest(id));
    setBusy(false);
    setError(result.error ?? "");
    setRecord(result.record);
  }
  useLinkedRequest(open);
  if (record)
    return <RecordView record={record} close={() => setRecord(undefined)} />;
  return (
    <div className="work">
      <h1>{title}</h1>
      {error && (
        <p role="alert" className="mt-4 text-sm">
          {error}
        </p>
      )}
      {!records ? (
        <p role="alert" className="mt-4 text-sm">
          Staffing requests could not be loaded. Refresh to try again.
        </p>
      ) : records.length ? (
        <RecordList records={records} disabled={() => busy} open={open} />
      ) : (
        <EmptyState title={empty}>{note}</EmptyState>
      )}
    </div>
  );
}
