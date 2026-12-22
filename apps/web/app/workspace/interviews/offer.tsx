"use client";
import type { components } from "@doxa/api-client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { offerTimes } from "./actions";
import { applicant, date, fromAlgiers, hoursLabel, slotLabel } from "./format";
import { SlotFields } from "./slot-fields";
import { Times } from "./times";

type Interview = components["schemas"]["Interview"];
type Assessor = components["schemas"]["AssessorOption"];
type TimeRequest = components["schemas"]["TimeRequest"];

/** Opens a dialog that offers the candidate new times for one interview. */
export function OfferButton({
  interview,
  assessors,
  message,
}: {
  interview: Interview;
  assessors: Assessor[];
  /** The candidate's request, if there is one. */
  message?: string;
}) {
  const [open, setOpen] = useState(false);
  const name = `${interview.application.source_id ?? "application"} ${interview.skill}`;
  return (
    <>
      <button
        className="secondary"
        aria-label={`Offer times for ${name}`}
        onClick={() => setOpen(true)}
      >
        Offer times
      </button>
      {open && (
        <OfferDialog
          interview={interview}
          assessor={assessors.find((a) => a.id === interview.assessor.id)}
          message={message}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}

function OfferDialog({
  interview,
  assessor,
  message,
  close,
}: {
  interview: Interview;
  assessor?: Assessor;
  message?: string;
  close: () => void;
}) {
  const router = useRouter();
  const [slots, setSlots] = useState([""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { appointment } = interview;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await offerTimes(interview.id, slots.map(fromAlgiers)).catch(
      () => ({ data: undefined, error: undefined }),
    );
    setBusy(false);
    if (!result.data)
      return setError(
        result.error ?? "Doxa is unavailable. Try again shortly.",
      );
    close();
    router.refresh();
  }
  return (
    <dialog
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      aria-labelledby="offer-title"
      className="decision interview-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <h2 id="offer-title">
          {interview.skill} interview · {applicant(interview.application)}
        </h2>
        {message && (
          <blockquote className="interview-quote">{message}</blockquote>
        )}
        <p className="my-3 text-sm text-(--muted)">
          {appointment
            ? `${slotLabel(appointment)} stays booked until the candidate confirms a new time.`
            : "The candidate confirms one of these times."}
          {assessor &&
            ` ${assessor.name}: ${hoursLabel(assessor.availability)}.`}
        </p>
        <fieldset disabled={busy} className="interview-form">
          <legend className="sr-only">New times</legend>
          <SlotFields slots={slots} onChange={setSlots} />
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
            {busy ? "Sending…" : "Send offer"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Candidates' open requests, whatever week is shown. */
export function TimeRequests({
  items,
  assessors,
}: {
  items: TimeRequest[];
  assessors: Assessor[];
}) {
  return (
    <section aria-labelledby="requests-title">
      <h2 id="requests-title">Requests for another time</h2>
      {!items.length ? (
        <p className="interview-empty">No candidate asks for another time.</p>
      ) : (
        <div className="campaign-table">
          <table>
            <thead>
              <tr>
                <th scope="col">Applicant</th>
                <th scope="col">Skill</th>
                <th scope="col">Assessor</th>
                <th scope="col">Request</th>
                <th scope="col">Current time</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map(({ interview, message, requested_at }) => (
                <tr key={interview.id}>
                  <td>
                    {applicant(interview.application)}
                    <span className="campaign-candidate">
                      {interview.campaign.title} ·{" "}
                      {interview.campaign.reference}
                    </span>
                  </td>
                  <td>{interview.skill}</td>
                  <td>{interview.assessor.name}</td>
                  <td className="interview-message">
                    {message}
                    <span className="campaign-candidate">
                      {date.format(new Date(requested_at))}
                    </span>
                  </td>
                  <td>
                    <Times interview={interview} />
                  </td>
                  <td>
                    <OfferButton
                      interview={interview}
                      assessors={assessors}
                      message={message}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
