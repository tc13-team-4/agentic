"use client";

import type { components } from "@doxa/api-client";
import { useState } from "react";
import { confirmPlan, previewPlan } from "./actions";
import {
  FormatField,
  LocationField,
  PreparationField,
  type Format,
} from "./fields";
import {
  applicant,
  date,
  fromAlgiers,
  slotLabel,
  time,
  toAlgiers,
} from "./format";

export type Plan = components["schemas"]["InterviewPlan"];
type Session = components["schemas"]["PlannedSession"];
type Blocked = components["schemas"]["BlockedSession"];
type Kept = components["schemas"]["KeptSession"];
type Obstacle = components["schemas"]["Obstacle"];

const unavailable = "Doxa is unavailable. Try again shortly.";
const list = new Intl.ListFormat("en-GB");
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const day = (value: string) => date.format(new Date(value + "T12:00:00Z"));
const name = (s: Session | Blocked) =>
  `${s.application.source_id ?? "application"} ${s.skill}`;
const same = (s: Session, k: { application: string; skill: string }) =>
  s.application.id === k.application && s.skill === k.skill;
const kept = (s: Session): Kept => ({
  application: s.application.id,
  skill: s.skill,
  assessor: s.assessor.id,
  starts_at: s.starts_at,
});

function whyBlocked({ obstacle, skill, qualified }: Blocked, minutes: number) {
  const names = list.format(qualified.map((a) => a.name));
  return {
    not_qualified: `No assessor has declared ${skill}.`,
    outside_hours: `No declared hours of ${minutes} minutes in this period for ${names}.`,
    assessor_booked: `Already booked for the whole period: ${names}.`,
    candidate_booked: `The candidate has another interview whenever an assessor is free (${names}).`,
    used_in_plan: `The remaining times are used by other sessions in this plan (${names}).`,
    no_longer_waiting: "Already planned, or no longer in evaluation.",
  }[obstacle];
}

function whyRefused(obstacle: Obstacle, skill: string, assessor: string) {
  return {
    not_qualified: `${assessor} no longer covers ${skill}.`,
    outside_hours: `${assessor} has no declared hours then, or the time is outside this period.`,
    assessor_booked: `${assessor} already has an interview then.`,
    candidate_booked: "The candidate already has an interview then.",
    used_in_plan: `Another session in this plan needs ${assessor} or the candidate then.`,
    no_longer_waiting: "Already planned, or no longer in evaluation.",
  }[obstacle];
}

/** The proposed sessions, the coordinator's changes to them, and one confirmation. */
export default function PlanReview({
  initial,
  assisted = false,
  confirmed,
  dismiss,
}: {
  initial: Plan;
  /** The plan was requested in the assistant. */
  assisted?: boolean;
  confirmed: (count: number) => void;
  dismiss: () => void;
}) {
  const [plan, setPlan] = useState(initial);
  const [changing, setChanging] = useState<Session | null>(null);
  const [format, setFormat] = useState<Format>("video");
  const [address, setAddress] = useState("");
  const [links, setLinks] = useState<Record<string, string>>({});
  const [preparation, setPreparation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [moved, setMoved] = useState<string[]>([]);
  const { sessions, blocked } = plan;
  // Sessions of one assessor never overlap, so each assessor needs one link.
  const assessors = [
    ...new Map(sessions.map((s) => [s.assessor.id, s.assessor.name])),
  ];

  const check = (keep: Kept[]) =>
    previewPlan(plan.campaign.id, {
      duration_minutes: plan.duration_minutes,
      starts_on: plan.starts_on,
      ends_on: plan.ends_on,
      keep,
    }).catch(() => ({ data: undefined, error: unavailable }));

  function adopt(next: Plan) {
    setMoved(
      next.refused.flatMap((r) => {
        const old = sessions.find((s) => same(s, r));
        return old
          ? `${name(old)}: ${whyRefused(r.obstacle, r.skill, old.assessor.name)}`
          : [];
      }),
    );
    setPlan(next);
    setStale(false);
    setError("");
  }

  /** Returns why the change is not possible, or nothing once it is applied. */
  async function change(session: Session, assessor: string, starts_at: string) {
    // The change comes last, so it is checked against the rest of the plan.
    const others = sessions.filter((s) => s !== session).map(kept);
    const result = await check([
      ...others,
      { ...kept(session), assessor, starts_at },
    ]);
    if (!result.data) return result.error ?? unavailable;
    const refused = result.data.refused.find((r) => same(session, r));
    if (refused) {
      const chosen =
        session.alternatives.find((a) => a.assessor.id === assessor)
          ?.assessor ?? session.assessor;
      return whyRefused(refused.obstacle, session.skill, chosen.name);
    }
    adopt(result.data);
    setChanging(null);
  }

  async function refresh() {
    setBusy(true);
    const result = await check(sessions.map(kept));
    setBusy(false);
    if (result.data) adopt(result.data);
    else setError(result.error ?? unavailable);
  }

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await confirmPlan(plan.campaign.id, {
      profile_version: plan.profile_version,
      duration_minutes: plan.duration_minutes,
      format,
      preparation: preparation.trim() || null,
      assisted,
      sessions: sessions.map((s) => ({
        ...kept(s),
        location: format === "video" ? links[s.assessor.id] : address,
      })),
    }).catch(() => ({ data: undefined, error: unavailable, stale: false }));
    setBusy(false);
    if (result.data) return confirmed(result.data.length);
    setStale(!!result.stale);
    setError(result.error ?? unavailable);
  }

  return (
    <div className="plan-review">
      <p>
        <strong>{plan.campaign.title}</strong> · {plan.duration_minutes} minutes
        · {day(plan.starts_on)} to {day(plan.ends_on)}
      </p>
      <p role="status" className="text-sm text-(--muted)">
        {sessions.length || blocked.length
          ? `${count(sessions.length, "session")} proposed` +
            (blocked.length ? `, ${blocked.length} not possible` : "")
          : "Every interview of this campaign is already planned"}
        {plan.existing > 0 &&
          `. ${count(plan.existing, "existing interview")} unchanged`}
        {plan.left_out > 0 &&
          `. ${plan.left_out} more to plan after these are confirmed`}
        .
      </p>
      {!!moved.length && (
        <div role="status" className="notice">
          These sessions could not stay as they were:
          <ul>
            {moved.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {!!sessions.length && (
        <Sessions items={sessions} disabled={busy} change={setChanging} />
      )}
      {!!blocked.length && (
        <BlockedList items={blocked} minutes={plan.duration_minutes} />
      )}
      <form onSubmit={confirm} className="interview-form">
        {!!sessions.length && (
          <fieldset disabled={busy} className="plan-details">
            <legend className="sr-only">Invitation details</legend>
            <FormatField value={format} change={setFormat} />
            {format === "video" ? (
              assessors.map(([id, assessor]) => (
                <LocationField
                  key={id}
                  label={`Meeting link for ${assessor}`}
                  format={format}
                  value={links[id] ?? ""}
                  change={(link) => setLinks({ ...links, [id]: link })}
                />
              ))
            ) : (
              <LocationField
                label="Address"
                format={format}
                value={address}
                change={setAddress}
              />
            )}
            <PreparationField value={preparation} change={setPreparation} />
            <p className="text-sm text-(--muted)">
              Confirming sends the invitations, and each candidate then confirms
              the time. Each assessor can open the applicant’s documents until
              three days after the interview.
            </p>
          </fieldset>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {stale ? (
            <button
              type="button"
              className="request-action"
              disabled={busy}
              onClick={refresh}
            >
              Refresh plan
            </button>
          ) : (
            !!sessions.length && (
              <button className="request-action" disabled={busy}>
                {busy
                  ? "Confirming…"
                  : `Confirm ${count(sessions.length, "interview")}`}
              </button>
            )
          )}
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={dismiss}
          >
            Dismiss plan
          </button>
        </div>
      </form>
      {changing && (
        <ChangeDialog
          session={changing}
          apply={(assessor, starts) => change(changing, assessor, starts)}
          close={() => setChanging(null)}
        />
      )}
    </div>
  );
}

function Sessions({
  items,
  disabled,
  change,
}: {
  items: Session[];
  disabled: boolean;
  change: (session: Session) => void;
}) {
  return (
    <div className="campaign-table">
      <table aria-label="Proposed sessions">
        <thead>
          <tr>
            <th scope="col">Skill</th>
            <th scope="col">Candidate</th>
            <th scope="col">Assessor</th>
            <th scope="col">Date and time</th>
            <th scope="col">Reason</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((s) => (
            <tr key={s.application.id + s.skill}>
              <td>{s.skill}</td>
              <td>{applicant(s.application)}</td>
              <td>{s.assessor.name}</td>
              <td>{slotLabel(s)}</td>
              <td className="plan-reason">
                Declared {s.skill}. Available{" "}
                {time.format(new Date(s.available_from))}–
                {time.format(new Date(s.available_until))}. In this period:{" "}
                {s.assessor.booked} already booked, {s.assessor.planned} in this
                plan.
              </td>
              <td>
                <button
                  type="button"
                  className="secondary"
                  disabled={disabled}
                  aria-label={`Change ${name(s)}`}
                  onClick={() => change(s)}
                >
                  Change
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BlockedList({
  items,
  minutes,
}: {
  items: Blocked[];
  minutes: number;
}) {
  return (
    <div>
      <h3>Not possible in this period</h3>
      <div className="campaign-table">
        <table aria-label="Sessions that are not possible">
          <thead>
            <tr>
              <th scope="col">Skill</th>
              <th scope="col">Candidate</th>
              <th scope="col">Reason</th>
            </tr>
          </thead>
          <tbody>
            {items.map((b) => (
              <tr key={b.application.id + b.skill}>
                <td>{b.skill}</td>
                <td>{applicant(b.application)}</td>
                <td>{whyBlocked(b, minutes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ChangeDialog({
  session,
  apply,
  close,
}: {
  session: Session;
  apply: (assessor: string, starts_at: string) => Promise<string | undefined>;
  close: () => void;
}) {
  const [assessor, setAssessor] = useState(session.assessor.id);
  const [starts, setStarts] = useState(toAlgiers(session.starts_at));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = [
    { assessor: session.assessor, free: true },
    ...session.alternatives,
  ];
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const problem = await apply(assessor, fromAlgiers(starts));
    setBusy(false);
    if (problem) setError(problem);
  }
  return (
    <dialog
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      aria-labelledby="change-title"
      className="decision interview-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <h2 id="change-title">
          {session.skill} · {applicant(session.application)}
        </h2>
        <fieldset disabled={busy} className="interview-form mt-4">
          <legend className="sr-only">Assessor and time</legend>
          <label>
            Assessor
            <select
              value={assessor}
              onChange={(e) => setAssessor(e.target.value)}
            >
              {options.map(({ assessor: a, free }) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.booked + a.planned} in this period ·{" "}
                  {free ? "free" : "not free"} at the proposed time
                </option>
              ))}
            </select>
          </label>
          <label>
            Start, Algiers time
            <input
              type="datetime-local"
              value={starts}
              onChange={(e) => setStarts(e.target.value)}
              required
            />
          </label>
        </fieldset>
        {error && (
          <p role="alert" className="mt-3">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button className="request-action" disabled={busy}>
            {busy ? "Checking…" : "Apply change"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
