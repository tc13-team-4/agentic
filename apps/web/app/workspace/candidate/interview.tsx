"use client";
import "../staffing/staffing.css";
import "../campaigns/campaigns.css";
import type { components } from "@doxa/api-client";
import { Field, Textarea } from "@doxa/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { chooseTime, requestTime } from "../interviews/actions";
import { date, formats, slotLabel } from "../interviews/format";
import { chosenSlot, SlotChoice } from "../interviews/slot-choice";

type Interview = components["schemas"]["CandidateInterview"];

/** One skill interview: its details, its time and how to change it. */
export function InterviewItem({ interview }: { interview: Interview }) {
  const { id, skill, appointment, request, slots } = interview;
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState("");
  const heading = "interview-" + id;
  return (
    <li aria-labelledby={heading}>
      <h4 id={heading}>{skill} interview</h4>
      <dl className="campaign-facts">
        <dt>Time</dt>
        <dd>
          {appointment ? (
            <strong>{slotLabel(appointment)}, Algiers time</strong>
          ) : (
            "Not confirmed yet"
          )}
        </dd>
        <dt>Format</dt>
        <dd>
          {formats[interview.format]} · {interview.duration_minutes} minutes
        </dd>
        <dt>{interview.format === "video" ? "Meeting link" : "Address"}</dt>
        <dd>
          {interview.format === "video" ? (
            <a href={interview.location} target="_blank" rel="noopener">
              {interview.location}
            </a>
          ) : (
            interview.location
          )}
        </dd>
        {interview.preparation && (
          <>
            <dt>Preparation</dt>
            <dd className="whitespace-pre-wrap">{interview.preparation}</dd>
          </>
        )}
        {request && (
          <>
            <dt>Your request</dt>
            <dd>
              {request.message}
              <span className="campaign-candidate">
                Sent {date.format(new Date(request.requested_at))}. Waiting for
                the coordinator.
              </span>
            </dd>
          </>
        )}
      </dl>
      {!!slots.length && (
        <ChooseTime
          interview={interview}
          onDone={() => {
            setAsking(false);
            setNotice("Time confirmed.");
          }}
        />
      )}
      {!slots.length && !appointment && !request && interview.can_ask && (
        <p>The offered times are no longer available.</p>
      )}
      {asking && interview.can_ask ? (
        <AskForTime
          id={id}
          onDone={() => {
            setAsking(false);
            setNotice("Request sent.");
          }}
          onCancel={() => setAsking(false)}
        />
      ) : (
        interview.can_ask && (
          <button
            type="button"
            className="secondary justify-self-start"
            aria-label={`Ask for another time for the ${skill} interview`}
            onClick={() => {
              setNotice("");
              setAsking(true);
            }}
          >
            Ask for another time
          </button>
        )
      )}
      <p role="status" className="campaign-candidate empty:hidden">
        {notice}
      </p>
    </li>
  );
}

function ChooseTime({
  interview,
  onDone,
}: {
  interview: Interview;
  onDone: () => void;
}) {
  const router = useRouter();
  const { id, slots, appointment } = interview;
  const [picked, setPicked] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const chosen = chosenSlot(slots, picked);
  return (
    <form
      className="slot-choice"
      onSubmit={(event) => {
        event.preventDefault();
        if (!chosen) return setError("Choose a time first.");
        setError("");
        start(async () => {
          const result = await chooseTime(id, chosen);
          if (result.data) onDone();
          else setError(result.error ?? "");
          router.refresh();
        });
      }}
    >
      <fieldset disabled={pending}>
        <legend>
          {appointment ? "New times offered" : "Choose a time"} (Algiers time)
        </legend>
        <SlotChoice slots={slots} value={chosen} onChange={setPicked} />
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <button className="request-action justify-self-start" disabled={pending}>
        {pending ? "Confirming…" : "Confirm time"}
      </button>
    </form>
  );
}

function AskForTime({
  id,
  onDone,
  onCancel,
}: {
  id: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const field = "ask-time-" + id;
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!message.trim()) return setError("Say when you are free.");
        start(async () => {
          const result = await requestTime(id, message);
          if (result.data) onDone();
          else setError(result.error);
          router.refresh();
        });
      }}
    >
      <Field id={field} label="When are you free?" error={error}>
        <Textarea
          id={field}
          value={message}
          maxLength={500}
          autoFocus
          aria-invalid={!!error}
          aria-describedby={error ? field + "-error" : undefined}
          onChange={(event) => setMessage(event.target.value)}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <button className="request-action" disabled={pending}>
          {pending ? "Sending…" : "Send request"}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
