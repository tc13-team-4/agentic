"use client";
import { invalidateInbox } from "../inbox/use-inbox";
import "./staffing.css";

import { useRouter } from "next/navigation";
import { useState, useRef, useTransition } from "react";
import { ArrowLeft, ChevronRight, Check, X } from "lucide-react";
import { EmptyState } from "@doxa/ui";
import { roles } from "../../roles";
import { Review } from "./review";
import {
  reviewRequest,
  type Result,
  type StaffingRecord,
  type StaffingSummary,
} from "./store";

import { History, Time, fields, type Field } from "./history";
import { lastActivity, nextStep, PreparationProgress } from "./tracker";
import { launchStep } from "./launch-step";
import { vacancyTotal } from "./schema";

export const offline = "Doxa is unavailable. Try again shortly.";
/** Treats a failed call to the web server like any other temporary failure. */
export async function attempt(call: Promise<Result>): Promise<Result> {
  return call.catch(() => ({ error: offline }));
}

function status(r: StaffingSummary | StaffingRecord) {
  return {
    draft: "Draft",
    submitted: (r.submission?.revision ?? 1) > 1 ? "Resubmitted" : "Submitted",
    clarification: "Clarification requested",
    approved:
      r.launch_stage === "closed"
        ? "Campaign closed"
        : r.campaign_version
          ? "Campaign active"
          : "Approved",
    denied: "Denied",
  }[r.status];
}
const next = {
  submitted: "HR review",
  clarification: "Manager reply",
  approved: "Recruiter · Prepare posting",
  denied: "Closed",
  draft: "Continue editing",
};
function queueStep(r: StaffingRecord | StaffingSummary) {
  if (r.status !== "approved") return next[r.status];
  const launch = launchStep(r);
  if (launch) return launch;
  if (!r.posting_submitted_at)
    return r.posting_updated_at
      ? "Recruiter · Posting in progress"
      : next.approved;
  return r.rubric_submitted_at
    ? "Ready for HR review"
    : "Manager · Finalize rubric";
}
export function RecordList({
  records,
  manager,
  disabled,
  open,
}: {
  records: StaffingSummary[];
  manager?: boolean;
  disabled?: (record: StaffingSummary) => boolean;
  open: (id: string) => void;
}) {
  return (
    <ul className="divide-y divide-(--line)" aria-label="Staffing requests">
      {records.map((r) => (
        <li key={r.id}>
          <button
            className="staff-row"
            disabled={disabled?.(r)}
            onClick={() => open(r.id)}
          >
            <span>
              <strong className="block font-medium">
                {r.job_title.trim() || "Untitled request"}
              </strong>
              <small>
                {r.department}
                {r.submission && " · Submitted by " + r.submission.submitted_by}
              </small>
            </span>
            <span>
              {r.vacancies
                .map((v) =>
                  manager
                    ? (v.location.trim() || "Location pending") +
                      " × " +
                      (v.count || "—")
                    : v.location,
                )
                .filter(Boolean)
                .join(", ") || "Location pending"}
              <small>
                {vacancyTotal(r.vacancies) ?? "—"}{" "}
                {vacancyTotal(r.vacancies) === "1" ? "vacancy" : "vacancies"} ·
                Target {r.target_date || "—"}
              </small>
            </span>
            <span>
              {r.submission ? "Revision " + r.submission.revision : "Saved"}
              <small>
                {manager && r.submission && "Submitted "}
                <Time value={r.submission?.submitted_at ?? r.updated_at} />
              </small>
              {manager && r.submission && r.status !== "submitted" && (
                <small>
                  Updated <Time value={lastActivity(r)} />
                </small>
              )}
            </span>
            <span>
              <strong className="font-medium" data-state={r.status}>
                {status(r)}
              </strong>
              <small>{manager ? nextStep(r) : queueStep(r)}</small>
            </span>
            <ChevronRight size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}
type Choice = { action: "approve" | "deny" | "clarify"; field?: Field };
export function RecordView({
  record,
  manager,
  close,
  update,
}: {
  record: StaffingRecord;
  manager?: boolean;
  close: () => void;

  update?: (r: StaffingRecord) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<Choice>({ action: "approve" });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = update && record.status === "submitted";
  function begin(c: Choice) {
    setChoice(c);
    setMessage("");
    setError("");
    dialog.current?.showModal();
  }
  async function confirm() {
    if (busy || !record.submission) return;
    setBusy(true);
    const result = await attempt(
      reviewRequest(record.id, {
        ...choice,
        message,
        revision: record.submission.revision,
      }),
    );
    setBusy(false);
    if (!result.record)
      return setError(
        result.conflict
          ? "This revision is no longer awaiting review. Refresh to see the latest request."
          : (result.error ?? offline),
      );
    dialog.current?.close();
    setMessage("");
    update?.(result.record);
    invalidateInbox();
    window.scrollTo(0, 0);
  }
  const ask = choice.field;
  const copy = {
    clarify: {
      title: ask && "Clarify " + fields[ask],
      note: "The request stays active while the manager responds.",
      button: "Send question",
    },
    approve: {
      title: "Approve staffing need?",
      note: "This final decision sends the approved revision to the recruiter for posting preparation.",
      button: "Confirm approval",
    },
    deny: {
      title: "Deny staffing need?",
      note: "This closes the request. The manager will see your reason.",
      button: "Confirm denial",
    },
  }[choice.action];
  return (
    <div className="request mx-auto max-w-[840px] px-5 py-6 sm:px-9 sm:py-8">
      <button className="quiet mb-3" onClick={close}>
        <ArrowLeft size={16} />
        Back to requests
      </button>
      <h1 className="wrap-anywhere">{record.content.jobTitle}</h1>
      {record.submission && (
        <p className="mt-1 text-sm text-(--muted)">
          Submitted to HR by {record.submission.submitted_by} ·{" "}
          <Time value={record.submission.submitted_at} /> · Revision{" "}
          {record.submission.revision}
        </p>
      )}
      <div
        role="status"
        className="my-4 flex flex-wrap items-center gap-2 border-y border-(--line) py-3 text-sm"
      >
        <strong data-state={record.status}>{status(record)}</strong>
        <span className="mr-auto">
          {manager ? nextStep(record) : queueStep(record)}
        </span>
        {!manager && record.status === "approved" && (
          <a className="secondary" href={"/workspace?preparation=" + record.id}>
            {!update
              ? "Open posting"
              : record.launch_stage === "review"
                ? "Review launch"
                : "View preparation"}
          </a>
        )}
        {active && (
          <div className="flex gap-2 max-sm:w-full max-sm:[&>button]:flex-1">
            <button
              className="secondary"
              onClick={() => begin({ action: "deny" })}
            >
              <X size={16} />
              Deny
            </button>
            <button
              className="request-action"
              onClick={() => begin({ action: "approve" })}
            >
              <Check size={16} />
              Approve
            </button>
          </div>
        )}
      </div>
      {manager && record.status === "approved" && (
        <PreparationProgress record={record} />
      )}
      <section aria-label="Progress">
        {manager && record.history.length > 0 && (
          <h2 className="mt-6 font-semibold">Request history</h2>
        )}
        {manager && record.status === "approved" && record.submission && (
          <p className="mt-2 text-sm">
            Sent to recruiter · Revision {record.submission.revision}
          </p>
        )}
        {record.history.map((e) => (
          <History key={e.revision} entry={e} />
        ))}
      </section>
      <Review
        request={record.content}
        ask={
          active ? (field) => begin({ action: "clarify", field }) : undefined
        }
      />
      <dialog
        ref={dialog}
        aria-labelledby="decision"
        className="decision"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2 id="decision">{copy.title}</h2>
        <p className="my-3 text-sm text-(--muted) wrap-anywhere">
          {record.content.jobTitle} · Revision {record.submission?.revision}
          <br />
          {copy.note}
        </p>
        <label>
          {ask ? "Question for manager" : "Rationale"}
          <textarea
            className="review-note"
            rows={4}
            maxLength={2000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            className="secondary"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button
            className="request-action"
            disabled={busy || !message.trim()}
            onClick={confirm}
          >
            {busy ? "Saving…" : copy.button}
          </button>
        </div>
      </dialog>
    </div>
  );
}

export function SubmittedRequests({
  records,
  selected,
  role,
}: {
  records: StaffingSummary[] | null;
  selected?: Result;
  role: "hr" | "recruiter";
}) {
  const router = useRouter();
  const [busy, navigate] = useTransition();
  const [record, setRecord] = useState(selected?.record);
  const [filter, setFilter] = useState("All");
  const hr = role === "hr";
  const { title, empty, note } = roles[role];
  const groups = {
    submitted: "Needs review",
    clarification: "Waiting",
    approved: "Decided",
    denied: "Decided",
    draft: "",
  };
  const group = (r: StaffingSummary) =>
    r.launch_stage === "review" ? "Needs review" : groups[r.status];
  const rank = (r: StaffingSummary) =>
    group(r) === "Needs review" ? 0 : r.status === "clarification" ? 1 : 2;
  const visible = records
    ?.filter((r) => filter === "All" || group(r) === filter)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (rank(a) === 0 ? a.target_date.localeCompare(b.target_date) : 0),
    );
  if (selected?.error)
    return (
      <div className="work">
        <a className="quiet" href="/workspace">
          Back to requests
        </a>
        <p role="alert">{selected.error}</p>
      </div>
    );
  if (record)
    return (
      <RecordView
        record={record}
        close={() => router.push("/workspace")}
        update={hr ? setRecord : undefined}
      />
    );
  return (
    <div className="work">
      <h1>{title}</h1>
      {hr ? (
        <div className="my-4 flex flex-wrap gap-1 text-sm">
          {["All", "Needs review", "Waiting", "Decided"].map((f) => (
            <button
              key={f}
              aria-pressed={f === filter}
              className="rounded-md px-3 py-2 text-(--muted) hover:bg-(--wash) aria-pressed:bg-(--badge) aria-pressed:text-(--accent)"
              onClick={() => setFilter(f)}
            >
              {f}
            </button>
          ))}
        </div>
      ) : (
        <h2 className="my-5 font-semibold">
          Approved needs · Postings and campaigns
        </h2>
      )}
      {busy && <p role="status">Opening request…</p>}
      {!visible ? (
        <p role="alert">
          Staffing requests could not be loaded. Refresh to try again.
        </p>
      ) : visible.length ? (
        <RecordList
          records={visible}
          disabled={() => busy}
          open={(id) => navigate(() => router.push("/workspace?request=" + id))}
        />
      ) : (
        <EmptyState title={filter === "All" ? empty : "No matching requests"}>
          {filter === "All" ? note : "Choose All to see other requests."}
        </EmptyState>
      )}
    </div>
  );
}
