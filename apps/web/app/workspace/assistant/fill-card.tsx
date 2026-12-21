"use client";

import { useState } from "react";
import { z } from "zod";
import { topics } from "../staffing/guide";
import { categories, type Category } from "../staffing/schema";
import { ActionCard } from "./action-card";
import type { BlockProps } from "./blocks";
import { showValue } from "./change-card";
import { useChat } from "./provider";

const texts = z.array(z.string());
// Mirrors what services/ai/assistant/fill.py found. Empty means not stated.
const facts = z.strictObject({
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
  uncategorized: texts,
});
const labels = {
  essential: "Essential",
  preferred: "Preferred",
  trainable: "Trainable",
};

/** Shows the facts read from the manager's words. It fills the form and never saves. */
export default function FillCard({ data, settled, settle }: BlockProps) {
  const { editing, fill, setOpen } = useChat();
  const [chosen, setChosen] = useState<Record<string, Category | "none">>({});
  const [failed, setFailed] = useState(false);
  const parsed = facts.safeParse(data);
  if (!parsed.success)
    return <p role="alert">This preview could not be shown. Ask again.</p>;
  const { uncategorized, ...stated } = parsed.data;
  const open = uncategorized.filter((skill) => !chosen[skill]);
  const fields = (Object.keys(stated) as (keyof typeof stated)[]).filter(
    (field) => stated[field].length > 0,
  );

  function add() {
    const values = { ...stated };
    for (const category of categories)
      values[category] = [
        ...stated[category],
        ...uncategorized.filter((skill) => chosen[skill] === category),
      ];
    if (!fill(values)) return setFailed(true);
    settle("Added to the form.");
    // On a small screen the panel covers the form.
    if (document.querySelector(".assistant:modal")) setOpen(false);
  }

  return (
    <>
      <ActionCard
        title="Fill in a new staffing request"
        affected="A new request in the form, not saved"
        recipients="Nobody"
        changes={fields.map((field) => ({
          label: topics[field],
          after: showValue(stated[field]),
        }))}
        notes={[]}
        confirmLabel="Add to the form"
        busy={false}
        blocked={
          settled
            ? undefined
            : editing
              ? "You have unsaved edits to a saved draft in the form. Save or discard them before filling in a new request."
              : open.length
                ? `Choose a category for ${open.join(", ")}.`
                : undefined
        }
        onConfirm={add}
        onDismiss={() => settle("Preview dismissed.")}
        inputs={
          !settled &&
          uncategorized.length > 0 && (
            <fieldset className="action-skills">
              <legend>Skills that need a category</legend>
              {uncategorized.map((skill) => (
                <label key={skill}>
                  <span>{skill}</span>
                  <select
                    value={chosen[skill] ?? ""}
                    onChange={(event) =>
                      setChosen({
                        ...chosen,
                        [skill]: event.target.value as Category | "none",
                      })
                    }
                  >
                    <option value="" disabled>
                      Choose…
                    </option>
                    {categories.map((category) => (
                      <option key={category} value={category}>
                        {labels[category]}
                      </option>
                    ))}
                    <option value="none">Leave out</option>
                  </select>
                </label>
              ))}
            </fieldset>
          )
        }
      >
        {settled && (
          <p role="status" className="action-result">
            {settled === "Added to the form."
              ? "Added to the form. Nothing is saved until you choose Save draft."
              : "Preview dismissed. Nothing was changed."}
          </p>
        )}
      </ActionCard>
      {failed && !settled && (
        <p role="alert">
          The form is busy or not available. Open your requests and try again.
        </p>
      )}
    </>
  );
}
