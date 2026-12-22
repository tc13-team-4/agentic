"use client";
import type { components } from "@doxa/api-client";
import { Field, Textarea } from "@doxa/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Time } from "../staffing/history";
import {
  approveNoHire,
  closeCampaign,
  proposeNoHire,
  type ClosureResult,
} from "./closure-actions";

type CampaignClosure = components["schemas"]["CampaignClosure"];

const button =
  "inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium disabled:opacity-60";
const primary = `${button} bg-(--accent) text-(--on-accent) hover:bg-(--accent-hover)`;
const secondary = `${button} border border-(--control) hover:bg-(--wash)`;

const sides = { hr: "HR", manager: "Manager" } as const;

/** A "Closed" badge for lists and headers. An open campaign shows none. */
export function CampaignState({ closedAt }: { closedAt?: string | null }) {
  return closedAt ? (
    <span className="campaign-flag">
      Closed <Time value={closedAt} />
    </span>
  ) : null;
}

function Summary({ summary }: { summary: CampaignClosure["summary"] }) {
  const counts = [
    ["Applications", summary.total],
    ["Rejected", summary.rejected],
    ["Unresolved", summary.unresolved],
    ["Forwarded to evaluation", summary.forwarded],
  ] as const;
  return (
    <dl
      aria-label="Screening summary"
      className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm"
    >
      {counts.map(([label, value]) => (
        <div key={label} className="border border-(--line) rounded-lg p-3">
          <dt className="text-(--muted)">{label}</dt>
          <dd className="text-lg font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Closing a campaign without finalists. HR and the request's manager approve
 * the same no-hire version, then HR records the closure.
 */
export function Closure({ data }: { data: CampaignClosure }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const { campaign, summary, proposal, closure } = data;
  const id = campaign.id;
  const run = (action: () => Promise<ClosureResult>) =>
    start(async () => {
      const result = await action();
      setError(result.error);
      if (!result.error) {
        setEditing(false);
        setReason("");
        router.refresh();
      }
    });
  const status = closure
    ? `Closed without a hire · ${data.vacancies} unfilled`
    : summary.closable
      ? "Open · Can close without finalists"
      : summary.forwarded > 0
        ? "Open · Applications are in evaluation"
        : `Open · ${summary.unresolved} unresolved application${summary.unresolved === 1 ? "" : "s"}`;
  return (
    <section aria-labelledby="closure" className="grid gap-4 max-w-3xl">
      <h2 id="closure" className="font-medium">
        Close without finalists
      </h2>
      <p role="status" className="font-medium">
        {status}
      </p>
      <Summary summary={summary} />
      {!closure && !summary.closable && (
        <p className="text-sm text-(--muted)">
          Closing without a hire needs every application rejected, or none at
          all.
        </p>
      )}
      {closure && (
        <p className="text-sm">
          {closure.closed_by} closed it under proposal V{closure.version}{" "}
          <span className="text-(--muted)">
            <Time value={closure.closed_at} />
          </span>
        </p>
      )}
      {proposal && (
        <article
          aria-label={`No-hire proposal V${proposal.version}`}
          className="grid gap-2 border border-(--line) rounded-lg p-4 text-sm"
        >
          <p>
            <strong className="font-medium">
              No-hire proposal V{proposal.version}
            </strong>{" "}
            · {proposal.vacancies} vacancies left unfilled · by{" "}
            {proposal.proposed_by}{" "}
            <span className="text-(--muted)">
              <Time value={proposal.proposed_at} />
            </span>
          </p>
          <p className="whitespace-pre-wrap wrap-anywhere">{proposal.reason}</p>
          <ul aria-label="Approvals" className="grid gap-1">
            {(["hr", "manager"] as const).map((side) => {
              const approval = proposal.approvals.find((a) => a.role === side);
              return (
                <li key={side}>
                  {sides[side]}:{" "}
                  {approval ? (
                    <>
                      Approved by {approval.by}{" "}
                      <span className="text-(--muted)">
                        <Time value={approval.at} />
                      </span>
                    </>
                  ) : (
                    <span className="text-(--muted)">Not approved yet</span>
                  )}
                </li>
              );
            })}
          </ul>
        </article>
      )}
      {editing ? (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!reason.trim()) return setError("Write a reason first.");
            if (reason.trim() === proposal?.reason)
              return setError("Change the reason to make a new version.");
            run(() => proposeNoHire(id, proposal?.version ?? 0, reason));
          }}
        >
          <Field
            id="no-hire-reason"
            label="Reason for not hiring"
            error={error}
          >
            <Textarea
              id="no-hire-reason"
              value={reason}
              maxLength={2000}
              aria-invalid={!!error}
              aria-describedby={error ? "no-hire-reason-error" : undefined}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          {proposal && (
            <p className="text-sm text-(--muted)">
              A new version replaces V{proposal.version}. Its approvals will no
              longer count.
            </p>
          )}
          <div className="flex gap-2">
            <button className={primary} disabled={pending}>
              {pending ? "Saving…" : "Propose no-hire"}
            </button>
            <button
              type="button"
              className={secondary}
              onClick={() => {
                setEditing(false);
                setError(undefined);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {data.can_approve && proposal && (
              <button
                className={primary}
                disabled={pending}
                onClick={() => run(() => approveNoHire(id, proposal.version))}
              >
                Approve V{proposal.version}
              </button>
            )}
            {data.can_close && proposal && (
              <button
                className={primary}
                disabled={pending}
                onClick={() => run(() => closeCampaign(id, proposal.version))}
              >
                Record closure
              </button>
            )}
            {data.can_propose && (
              <button
                className={secondary}
                onClick={() => {
                  setEditing(true);
                  setReason(proposal?.reason ?? "");
                }}
              >
                {proposal ? "Change proposal" : "Propose no-hire"}
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm text-(--danger)">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
