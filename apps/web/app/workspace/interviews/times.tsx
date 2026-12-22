import type { components } from "@doxa/api-client";
import { slotLabel } from "./format";

type Interview = components["schemas"]["Interview"];

/** The one current time of an interview, its open offers and its past times. */
export function Times({ interview }: { interview: Interview }) {
  const { appointment, slots, past_appointments, status } = interview;
  return (
    <div className="interview-times">
      {appointment && <strong>{slotLabel(appointment)}</strong>}
      {status === "confirmed" && !appointment && (
        <span className="campaign-candidate">No time chosen yet</span>
      )}
      {!!slots.length && (
        <>
          {status === "confirmed" && (
            <span className="campaign-candidate">
              Offered to the candidate:
            </span>
          )}
          <ul className="interview-slots">
            {slots.map((slot) => (
              <li key={slot.starts_at}>
                {slotLabel(slot)}
                {slot.taken && <span className="campaign-flag">Taken</span>}
                {!slot.within_availability && (
                  <span className="campaign-flag">Outside availability</span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {past_appointments.map((past) => (
        <span key={past.confirmed_at} className="campaign-candidate">
          {past.status === "canceled" ? "Canceled" : "Replaced"}:{" "}
          {slotLabel(past)}
        </span>
      ))}
    </div>
  );
}
