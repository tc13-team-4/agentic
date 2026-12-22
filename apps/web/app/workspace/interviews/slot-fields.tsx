"use client";

/** "2026-12-28T10:00" in Algiers, which keeps UTC+1 all year. */
export const algiers = (local: string) =>
  new Date(local + ":00+01:00").toISOString();

/** One to ten start times, as `datetime-local` values. */
export function SlotFields({
  slots,
  onChange,
}: {
  slots: string[];
  onChange: (slots: string[]) => void;
}) {
  return (
    <fieldset>
      <legend>Offered slots, Algiers time</legend>
      {slots.map((slot, n) => (
        <div key={n} className="interview-slot">
          <input
            type="datetime-local"
            aria-label={`Slot ${n + 1}`}
            value={slot}
            onChange={(e) =>
              onChange(slots.map((s, i) => (i === n ? e.target.value : s)))
            }
            required
          />
          {slots.length > 1 && (
            <button
              type="button"
              className="secondary"
              aria-label={`Remove slot ${n + 1}`}
              onClick={() => onChange(slots.filter((_, i) => i !== n))}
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
          onClick={() => onChange([...slots, ""])}
        >
          Add a slot
        </button>
      )}
    </fieldset>
  );
}
