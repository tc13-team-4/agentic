"use client";
import "../staffing/staffing.css";
import "../campaigns/campaigns.css";
import "./interviews.css";
import type { components } from "@doxa/api-client";
import { EmptyState } from "@doxa/ui";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  confirmInterviews,
  discardInterview,
  proposeInterviews,
} from "./actions";
import { date, formats, shift, slotLabel, weekdays } from "./format";

type Schedule = components["schemas"]["Schedule"];
type Unscheduled = components["schemas"]["Unscheduled"];
type Interview = components["schemas"]["Interview"];
type Assessor = components["schemas"]["AssessorOption"];
type Format = components["schemas"]["InterviewFormat"];

const unavailable = "Doxa is unavailable. Try again shortly.";
const rowKey = (u: Unscheduled) => u.application.id + "/" + u.skill_key;
const applicant = (a: {
  source_id?: string | null;
  candidate?: string | null;
}) => [a.source_id ?? "Application", a.candidate].filter(Boolean).join(" · ");

export function hoursLabel(hours: Assessor["availability"]) {
  return hours.length
    ? hours
        .map((h) => `${weekdays[h.weekday - 1]} ${h.starts}–${h.ends}`)
        .join(", ")
    : "No hours declared";
}

/** The coordinator's week: what to plan, confirm, and follow up. */
export default function WeeklySchedule({
  title,
  schedule,
}: {
  title: string;
  schedule: Schedule;
}) {
  const { counts, starts_on, ends_on } = schedule;
  const tiles: [string, number][] = [
    ["Unscheduled", counts.unscheduled],
    ["Pending confirmation", counts.pending],
    ["Confirmed this week", counts.confirmed],
    ["Outstanding evaluations", counts.outstanding],
  ];
  return (
    <div className="work interviews">
      <h1>{title}</h1>
      <nav aria-label="Week" className="interview-week">
        <a
          className="secondary"
          href={"/workspace?week=" + shift(starts_on, -7)}
        >
          Previous week
        </a>
        <strong>
          {date.format(new Date(starts_on + "T12:00:00Z"))} –{" "}
          {date.format(new Date(ends_on + "T12:00:00Z"))}
        </strong>
        <a
          className="secondary"
          href={"/workspace?week=" + shift(starts_on, 7)}
        >
          Next week
        </a>
      </nav>
      <dl className="interview-counts">
        {tiles.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <UnscheduledList
        items={schedule.unscheduled}
        assessors={schedule.assessors}
      />
      <PendingList items={schedule.pending} />
      <section aria-labelledby="confirmed-title">
        <h2 id="confirmed-title">Confirmed this week</h2>
        <InterviewTable
          items={schedule.confirmed}
          empty="No confirmed interview has a slot this week."
        />
      </section>
      <section aria-labelledby="outstanding-title">
        <h2 id="outstanding-title">Outstanding evaluations</h2>
        <p className="campaign-meta">
          Confirmed interviews whose last offered slot has passed, with no
          evaluation yet.
        </p>
        <InterviewTable
          items={schedule.outstanding}
          empty="Nothing outstanding."
        />
      </section>
    </div>
  );
}

function Slots({ interview }: { interview: Interview }) {
  return (
    <ul className="interview-slots">
      {interview.slots.map((slot) => (
        <li key={slot.starts_at}>
          {slotLabel(slot)}
          {!slot.within_availability && (
            <span className="campaign-flag">Outside availability</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function InterviewTable({
  items,
  empty,
  select,
}: {
  items: Interview[];
  empty: string;
  select?: {
    selected: string[];
    toggle: (id: string) => void;
    discard: (interview: Interview) => void;
    busy: boolean;
  };
}) {
  if (!items.length) return <p className="interview-empty">{empty}</p>;
  return (
    <div className="campaign-table">
      <table>
        <thead>
          <tr>
            {select && (
              <th scope="col">
                <span className="sr-only">Select</span>
              </th>
            )}
            <th scope="col">Applicant</th>
            <th scope="col">Skill</th>
            <th scope="col">Assessor</th>
            <th scope="col">Details</th>
            <th scope="col">Offered slots</th>
            {select && (
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {items.map((i) => {
            const name = `${i.application.source_id ?? "application"} ${i.skill}`;
            return (
              <tr key={i.id}>
                {select && (
                  <td>
                    <input
                      type="checkbox"
                      className="size-4 accent-(--accent)"
                      aria-label={`Select ${name}`}
                      checked={select.selected.includes(i.id)}
                      onChange={() => select.toggle(i.id)}
                    />
                  </td>
                )}
                <td>
                  {applicant(i.application)}
                  <span className="campaign-candidate">
                    {i.campaign.title} · {i.campaign.reference}
                  </span>
                </td>
                <td>{i.skill}</td>
                <td>{i.assessor.name}</td>
                <td>
                  {formats[i.format]} · {i.duration_minutes} min
                  <span className="campaign-candidate">{i.location}</span>
                  {i.access_ends_at && (
                    <span className="campaign-candidate">
                      Access until {date.format(new Date(i.access_ends_at))}
                    </span>
                  )}
                </td>
                <td>
                  <Slots interview={i} />
                </td>
                {select && (
                  <td>
                    <button
                      className="secondary"
                      disabled={select.busy}
                      aria-label={`Discard ${name}`}
                      onClick={() => select.discard(i)}
                    >
                      Discard
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PendingList({ items }: { items: Interview[] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const chosen = items.filter((i) => selected.includes(i.id));
  const toggle = (id: string) =>
    setSelected((list) =>
      list.includes(id) ? list.filter((i) => i !== id) : [...list, id],
    );
  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await confirmInterviews(chosen.map((i) => i.id)).catch(
      () => ({ data: undefined, error: unavailable }),
    );
    setBusy(false);
    if (!result.data) return setError(result.error ?? unavailable);
    dialog.current?.close();
    setSelected([]);
    router.refresh();
  }
  async function discard(interview: Interview) {
    setBusy(true);
    setNotice("");
    const result = await discardInterview(interview.id).catch(() => ({
      data: undefined,
      error: unavailable,
    }));
    setBusy(false);
    if (!result.data) return setNotice(result.error ?? unavailable);
    setSelected((list) => list.filter((id) => id !== interview.id));
    router.refresh();
  }
  return (
    <section aria-labelledby="pending-title">
      <h2 id="pending-title">Pending confirmation</h2>
      <p className="campaign-meta">
        Proposals are not sent. Assessors and candidates see an interview only
        once you confirm it.
      </p>
      {!!items.length && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <span className="text-sm text-(--muted)" role="status">
            {chosen.length} selected
          </span>
          <button
            className="request-action"
            disabled={busy || !chosen.length}
            onClick={() => {
              setError("");
              dialog.current?.showModal();
            }}
          >
            Confirm invitations…
          </button>
        </div>
      )}
      {notice && <p role="alert">{notice}</p>}
      <InterviewTable
        items={items}
        empty="No proposal waits for confirmation."
        select={{ selected, toggle, discard, busy }}
      />
      <dialog
        ref={dialog}
        aria-labelledby="confirm-title"
        className="decision"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2 id="confirm-title">
          Send {chosen.length} invitation{chosen.length === 1 ? "" : "s"}?
        </h2>
        <p className="my-3 text-sm text-(--muted)">
          Each is confirmed once. Its assessor can open that applicant’s
          documents until three days after the last offered slot.
        </p>
        <ul className="my-2 space-y-1 text-sm">
          {chosen.map((i) => (
            <li key={i.id}>
              {i.application.source_id ?? "Application"} · {i.skill} ·{" "}
              {i.assessor.name}
            </li>
          ))}
        </ul>
        {error && (
          <p role="alert" className="mt-3">
            {error}
          </p>
        )}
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
            disabled={busy || !chosen.length}
            onClick={confirm}
          >
            {busy ? "Sending…" : `Send ${chosen.length}`}
          </button>
        </div>
      </dialog>
    </section>
  );
}

function UnscheduledList({
  items,
  assessors,
}: {
  items: Unscheduled[];
  assessors: Assessor[];
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [invite, setInvite] = useState<Unscheduled[] | null>(null);
  const chosen = items.filter((u) => selected.includes(rowKey(u)));
  const together =
    chosen.length > 0 &&
    chosen.every(
      (u) =>
        u.campaign.id === chosen[0].campaign.id &&
        u.skill_key === chosen[0].skill_key,
    );
  const toggle = (key: string) =>
    setSelected((list) =>
      list.includes(key) ? list.filter((k) => k !== key) : [...list, key],
    );
  return (
    <section aria-labelledby="unscheduled-title">
      <h2 id="unscheduled-title">Unscheduled applicants</h2>
      <p className="campaign-meta">
        Each forwarded applicant needs one interview per essential skill.
      </p>
      {!items.length ? (
        <EmptyState title="Nothing to plan">
          Forwarded applicants appear here for each skill without an interview.
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <span className="text-sm text-(--muted)" role="status">
              {chosen.length} selected
              {chosen.length > 0 &&
                !together &&
                " · choose one campaign and skill to invite together"}
            </span>
            <button
              className="request-action"
              disabled={!together}
              onClick={() => setInvite(chosen)}
            >
              Invite selected…
            </button>
          </div>
          <div className="campaign-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="sr-only">Select</span>
                  </th>
                  <th scope="col">Applicant</th>
                  <th scope="col">Campaign</th>
                  <th scope="col">Skill</th>
                  <th scope="col">Forwarded</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((u) => {
                  const name = `${u.application.source_id ?? "application"} ${u.skill}`;
                  return (
                    <tr key={rowKey(u)}>
                      <td>
                        <input
                          type="checkbox"
                          className="size-4 accent-(--accent)"
                          aria-label={`Select ${name}`}
                          checked={selected.includes(rowKey(u))}
                          onChange={() => toggle(rowKey(u))}
                        />
                      </td>
                      <td>{applicant(u.application)}</td>
                      <td>
                        {u.campaign.title}
                        <span className="campaign-candidate">
                          {u.campaign.reference}
                        </span>
                      </td>
                      <td>{u.skill}</td>
                      <td>{date.format(new Date(u.forwarded_at))}</td>
                      <td>
                        <button
                          className="secondary"
                          aria-label={`Invite ${name}`}
                          onClick={() => setInvite([u])}
                        >
                          Invite
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {invite && (
        <InviteDialog
          items={invite}
          assessors={assessors}
          close={(sent) => {
            setInvite(null);
            if (sent) setSelected([]);
          }}
        />
      )}
    </section>
  );
}

/** "2026-12-28T10:00" in Algiers, which keeps UTC+1 all year. */
const algiers = (local: string) => new Date(local + ":00+01:00").toISOString();

function InviteDialog({
  items,
  assessors,
  close,
}: {
  items: Unscheduled[];
  assessors: Assessor[];
  close: (sent: boolean) => void;
}) {
  const router = useRouter();
  const { skill, skill_key, campaign } = items[0];
  const eligible = assessors.filter((a) =>
    a.skills.some((s) => s.key === skill_key),
  );
  const [assessor, setAssessor] = useState(eligible[0]?.id ?? "");
  const [duration, setDuration] = useState("60");
  const [format, setFormat] = useState<Format>("video");
  const [location, setLocation] = useState("");
  const [preparation, setPreparation] = useState("");
  const [slots, setSlots] = useState<string[]>([""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const chosen = eligible.find((a) => a.id === assessor);
  const ready =
    !!chosen &&
    location.trim() !== "" &&
    slots.length > 0 &&
    slots.every((s) => s !== "");
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    const result = await proposeInterviews(campaign.id, {
      applications: items.map((u) => u.application.id),
      skill,
      assessor,
      duration_minutes: Number(duration),
      format,
      location: location.trim(),
      preparation: preparation.trim() || null,
      slots: slots.map(algiers),
    }).catch(() => ({ data: undefined, error: unavailable }));
    setBusy(false);
    if (!result.data) return setError(result.error ?? unavailable);
    close(true);
    router.refresh();
  }
  return (
    <dialog
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      aria-labelledby="invite-title"
      className="decision interview-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close(false);
      }}
    >
      <form onSubmit={submit}>
        <h2 id="invite-title">
          {skill} interview{items.length > 1 ? "s" : ""} · {campaign.title}
        </h2>
        <p className="my-3 text-sm text-(--muted)">
          {items.length > 1
            ? `One separate interview for each of ${items.length} applicants: `
            : "For "}
          {items
            .map((u) => u.application.source_id ?? "Application")
            .join(", ")}
          . Nothing is sent until you confirm.
        </p>
        <fieldset disabled={busy} className="interview-form">
          <legend className="sr-only">Interview details</legend>
          <label>
            Assessor
            <select
              value={assessor}
              onChange={(e) => setAssessor(e.target.value)}
              required
            >
              {!eligible.length && (
                <option value="">No eligible assessor</option>
              )}
              {eligible.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.upcoming} upcoming
                </option>
              ))}
            </select>
          </label>
          <p className="text-sm text-(--muted)">
            {chosen
              ? "Available " + hoursLabel(chosen.availability)
              : `No assessor has declared ${skill} as expertise.`}
          </p>
          <label>
            Duration in minutes
            <input
              type="number"
              min={15}
              max={240}
              step={5}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              required
            />
          </label>
          <fieldset>
            <legend>Format</legend>
            {(Object.keys(formats) as Format[]).map((f) => (
              <label key={f} className="inline-flex items-center gap-2 mr-4">
                <input
                  type="radio"
                  name="format"
                  className="size-4 accent-(--accent)"
                  checked={format === f}
                  onChange={() => setFormat(f)}
                />
                {formats[f]}
              </label>
            ))}
          </fieldset>
          <label>
            {format === "video" ? "Meeting link" : "Address"}
            <input
              type={format === "video" ? "url" : "text"}
              placeholder={format === "video" ? "https://" : undefined}
              maxLength={500}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              required
            />
          </label>
          <label>
            Preparation details (optional)
            <textarea
              className="review-note"
              rows={3}
              maxLength={2000}
              value={preparation}
              onChange={(e) => setPreparation(e.target.value)}
            />
          </label>
          <fieldset>
            <legend>Offered slots, Algiers time</legend>
            {slots.map((slot, n) => (
              <div key={n} className="interview-slot">
                <input
                  type="datetime-local"
                  aria-label={`Slot ${n + 1}`}
                  value={slot}
                  onChange={(e) =>
                    setSlots(
                      slots.map((s, i) => (i === n ? e.target.value : s)),
                    )
                  }
                  required
                />
                {slots.length > 1 && (
                  <button
                    type="button"
                    className="secondary"
                    aria-label={`Remove slot ${n + 1}`}
                    onClick={() => setSlots(slots.filter((_, i) => i !== n))}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            {slots.length < 10 && (
              <button
                type="button"
                className="secondary"
                onClick={() => setSlots([...slots, ""])}
              >
                Add a slot
              </button>
            )}
          </fieldset>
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
            onClick={() => close(false)}
          >
            Cancel
          </button>
          <button className="request-action" disabled={busy || !ready}>
            {busy
              ? "Saving…"
              : `Propose ${items.length} interview${items.length > 1 ? "s" : ""}`}
          </button>
        </div>
      </form>
    </dialog>
  );
}
