"use client";

import { useState } from "react";
import { z } from "zod";
import { topics, type Topic } from "../staffing/guide";
import { attempt } from "../staffing/records";
import { methods } from "../staffing/schema";
import { saveDraft } from "../staffing/store";
import { ActionCard, type Change } from "./action-card";
import type { BlockProps } from "./blocks";
import { useChat } from "./provider";

const texts = z.array(z.string());
// A draft may be incomplete, so this checks its shape and leaves values untouched.
const content = z.strictObject({
  jobTitle: z.string(),
  department: z.string(),
  justification: z.string(),
  targetDate: z.string(),
  vacancies: z.array(
    z.strictObject({ location: z.string(), count: z.string() }),
  ),
  responsibilities: texts,
  essential: texts,
  preferred: texts,
  trainable: texts,
  criteria: z.array(
    z.strictObject({
      skill: z.string(),
      criterion: z.string(),
      method: z.enum(methods),
      anchors: texts,
    }),
  ),
});
const proposal = z
  .strictObject({
    id: z.uuid(),
    version: z.int().positive(),
    before: content,
    after: content,
    notes: texts,
  })
  // The card does not show the grid, so it must never carry a change to it.
  .refine(
    ({ before, after }) =>
      JSON.stringify(before.criteria) === JSON.stringify(after.criteria),
  );

export function showValue(value: z.infer<typeof content>[Topic]) {
  if (typeof value === "string")
    return z.iso.date().safeParse(value).success
      ? new Date(value).toLocaleDateString("en-US", {
          dateStyle: "long",
          timeZone: "UTC",
        })
      : value;
  return value
    .map((item) =>
      typeof item === "string"
        ? item
        : "location" in item
          ? `${item.location || "Location missing"}: ${item.count || "no count"}`
          : item.criterion,
    )
    .join("\n");
}

export default function ChangeCard({
  data,
  latest,
  settled,
  settle,
  choose,
}: BlockProps) {
  const { editing, announce } = useChat();
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState("");
  const parsed = proposal.safeParse(data);
  if (!parsed.success)
    return <p role="alert">This preview could not be shown. Ask again.</p>;
  const { id, version, before, after, notes } = parsed.data;
  const title = before.jobTitle.trim() || "Untitled request";
  const changes: Change[] = (Object.keys(topics) as Topic[]).flatMap((field) =>
    JSON.stringify(before[field]) === JSON.stringify(after[field])
      ? []
      : {
          label: topics[field],
          before: showValue(before[field]),
          after: showValue(after[field]),
        },
  );

  async function confirm() {
    setBusy(true);
    setError("");
    // Sends the content on this card. Axum checks access and the version again.
    const result = await attempt(
      saveDraft(id, version, after, { assisted: true }),
    );
    setBusy(false);
    if (result.record) {
      announce(result.record);
      settle("Change saved.");
    } else if (result.conflict) setStale(true);
    else setError(result.error ?? "This change could not be saved.");
  }

  const outcome =
    settled === "Change saved." ? (
      <p role="status" className="action-result">
        Change saved to your draft. It has not been sent to HR.
      </p>
    ) : settled ? (
      <p role="status" className="action-result">
        Preview dismissed. Nothing was changed.
      </p>
    ) : stale ? (
      <div role="alert" className="action-result">
        <p>
          This request was edited or submitted after the preview. Nothing was
          saved from this card.
        </p>
        {latest && (
          <button
            type="button"
            className="choice"
            onClick={() => choose("change:" + id, "Preview again")}
          >
            Preview again
          </button>
        )}
      </div>
    ) : undefined;
  return (
    <>
      <ActionCard
        title="Change a staffing draft"
        affected={`${title}, your draft`}
        recipients="Nobody. Only you can see this draft."
        changes={changes}
        notes={notes}
        confirmLabel="Confirm and save"
        busy={busy}
        blocked={
          !outcome && editing === id
            ? "You have unsaved edits to this draft in the form. Save or discard them, then ask for this change again."
            : undefined
        }
        onConfirm={confirm}
        onDismiss={() => settle("Preview dismissed.")}
      >
        {outcome}
      </ActionCard>
      {error && !outcome && (
        <p role="alert">{error} Confirming again cannot save it twice.</p>
      )}
    </>
  );
}
