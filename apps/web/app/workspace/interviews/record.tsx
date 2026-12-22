"use client";
import type { components } from "@doxa/api-client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { recordTime } from "./actions";
import { applicant } from "./format";
import { chosenSlot, SlotChoice } from "./slot-choice";

type Interview = components["schemas"]["Interview"];

/** Records the time agreed with an applicant who cannot choose one online. */
export function RecordButton({ interview }: { interview: Interview }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { id, skill, application } = interview;
  const free = interview.slots.filter((slot) => !slot.taken);
  const chosen = chosenSlot(free, picked);
  const title = "record-" + id;
  if (!free.length) return null;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!chosen) return setError("Choose a time first.");
    setBusy(true);
    setError("");
    const result = await recordTime(id, chosen).catch(() => ({
      data: undefined,
      error: undefined,
    }));
    setBusy(false);
    if (!result.data)
      return setError(
        result.error ?? "Doxa is unavailable. Try again shortly.",
      );
    dialog.current?.close();
    router.refresh();
  }
  return (
    <>
      <button
        className="secondary"
        aria-label={`Record time for ${application.source_id ?? "application"} ${skill}`}
        onClick={() => {
          setError("");
          dialog.current?.showModal();
        }}
      >
        Record time
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={title}
        className="decision"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2 id={title}>
          {skill} interview · {applicant(application)}
        </h2>
        <p className="my-3 text-sm text-(--muted)">
          This applicant has no account. Record the time you agreed with them.
        </p>
        <form className="slot-choice" onSubmit={submit}>
          <fieldset disabled={busy}>
            <legend>Agreed time (Algiers time)</legend>
            <SlotChoice slots={free} value={chosen} onChange={setPicked} />
          </fieldset>
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            <button className="request-action" disabled={busy}>
              {busy ? "Saving…" : "Record time"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
