"use client";
import "../../../staffing/staffing.css";
import "../../evaluation.css";
import type { components } from "@doxa/api-client";
import { Field, Textarea } from "@doxa/ui";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useUnsavedWarning } from "../../../use-unsaved-warning";
import { saveEvaluation, submitEvaluation } from "../../actions";
import { averageLabel, sessionKinds } from "../../format";

type Evaluation = components["schemas"]["Evaluation"];
type Draft = Omit<components["schemas"]["EvaluationInput"], "version">;
type Answer = Draft["answers"][number];
type Criterion = components["schemas"]["RubricCriterion"];

const unavailable = "Doxa is unavailable. Try again shortly.";
const limit = 4000;

const draftOf = (evaluation: Evaluation): Draft => ({
  kind: evaluation.kind,
  exercise_result: evaluation.exercise_result,
  answers: evaluation.answers.map((a) => ({
    criterion_id: a.criterion.id,
    observations: a.observations,
    rating: a.rating,
    not_applicable: a.not_applicable,
  })),
});

/** Saves the draft in order, one request at a time, shortly after each change. */
function useAutosave(initial: Evaluation) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(() => draftOf(initial));
  const [state, setState] = useState<"saved" | "unsaved" | "saving">("saved");
  const [error, setError] = useState("");
  const latest = useRef(draft);
  const stored = useRef(initial);
  const clean = useRef(draft);
  // A save without an answer may have been stored, so it is repeated unchanged.
  const unanswered = useRef<Draft>(undefined);
  const running = useRef<Promise<Evaluation | undefined>>(undefined);

  async function run() {
    setState("saving");
    setError("");
    while (clean.current !== latest.current) {
      const body = unanswered.current ?? latest.current;
      unanswered.current = body;
      const result = await saveEvaluation(stored.current.interview.id, {
        ...body,
        version: stored.current.version,
      }).catch(() => ({ data: undefined, error: unavailable }));
      if (!result.data) {
        setState("unsaved");
        setError(result.error ?? unavailable);
        return undefined;
      }
      unanswered.current = undefined;
      clean.current = body;
      stored.current = result.data;
      setSaved(result.data);
    }
    setState("saved");
    return stored.current;
  }
  /** Saves what is not saved yet. Resolves to nothing when that fails. */
  function save() {
    if (clean.current === latest.current)
      return Promise.resolve(stored.current);
    running.current ??= run().finally(() => {
      running.current = undefined;
    });
    return running.current;
  }
  function change(patch: Partial<Draft>) {
    latest.current = { ...latest.current, ...patch };
    setDraft(latest.current);
    if (!running.current) setState("unsaved");
  }
  useEffect(() => {
    if (clean.current === draft) return;
    const timer = setTimeout(save, 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save reads refs only
  }, [draft]);
  useUnsavedWarning(state !== "saved");
  return { saved, draft, state, error, change, save };
}

function Rating({
  criterion,
  answer,
  change,
}: {
  criterion: Criterion;
  answer: Answer;
  change: (patch: Partial<Answer>) => void;
}) {
  const option = (
    label: string,
    guidance: string,
    checked: boolean,
    patch: Partial<Answer>,
  ) => (
    <label key={label}>
      <input
        type="radio"
        name={"rating-" + criterion.id}
        className="size-4 accent-(--accent)"
        checked={checked}
        onChange={() => change(patch)}
      />
      <strong>{label}</strong>
      <span>{guidance}</span>
    </label>
  );
  return (
    <fieldset id={"rating-" + criterion.id} tabIndex={-1}>
      <legend>Rating</legend>
      {criterion.anchors.map((anchor, n) =>
        option(String(n + 1), anchor, answer.rating === n + 1, {
          rating: n + 1,
          not_applicable: false,
        }),
      )}
      {option("N/A", "Not applicable to this session", answer.not_applicable, {
        rating: null,
        not_applicable: true,
      })}
    </fieldset>
  );
}

/** What the saved draft still needs, each linked to its field. */
function Missing({ evaluation }: { evaluation: Evaluation }) {
  const names = new Map(
    evaluation.answers.map((a) => [a.criterion.id, a.criterion.criterion]),
  );
  const describe = {
    kind: () => ["kind", "Kind of session"],
    exercise_result: () => ["exercise", "Exercise result"],
    rating: (id: string) => ["rating-" + id, "Rating · " + names.get(id)],
    observations: (id: string) => [
      "observations-" + id,
      "Observations · " + names.get(id),
    ],
  };
  if (!evaluation.missing.length) return <p>Every answer is complete.</p>;
  return (
    <>
      <p>Still missing:</p>
      <ul aria-label="Missing answers">
        {evaluation.missing.map((m) => {
          const [target, label] = describe[m.field](m.criterion_id ?? "");
          return (
            <li key={target}>
              <a
                href={"#" + target}
                onClick={(event) => {
                  event.preventDefault();
                  document.getElementById(target)?.focus();
                }}
              >
                {label}
              </a>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function EvaluationForm({ initial }: { initial: Evaluation }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const { saved, draft, state, error, change, save } = useAutosave(initial);
  const [refusal, setRefusal] = useState("");
  const [busy, setBusy] = useState(false);
  const answer = (id: string, patch: Partial<Answer>) =>
    change({
      answers: draft.answers.map((a) =>
        a.criterion_id === id ? { ...a, ...patch } : a,
      ),
    });
  async function review() {
    setRefusal("");
    const current = await save();
    if (!current) return;
    if (current.missing.length)
      return setRefusal("Complete the missing answers before you submit.");
    const { appointment } = current.interview;
    if (!appointment || new Date(appointment.starts_at) > new Date())
      return setRefusal(
        "You can submit once the confirmed interview time has started. Reload the page if that time has changed.",
      );
    dialog.current?.showModal();
  }
  async function submit() {
    setBusy(true);
    const result = await submitEvaluation(
      saved.interview.id,
      saved.version,
    ).catch(() => ({ data: undefined, error: unavailable }));
    setBusy(false);
    dialog.current?.close();
    if (!result.data) return setRefusal(result.error ?? unavailable);
    router.refresh();
  }
  return (
    <form
      className="evaluation"
      onSubmit={(event) => {
        event.preventDefault();
        void review();
      }}
      onBlur={() => void save()}
    >
      <fieldset id="kind" tabIndex={-1} className="evaluation-kinds">
        <legend>Kind of session</legend>
        {Object.entries(sessionKinds).map(([kind, label]) => (
          <label key={kind}>
            <input
              type="radio"
              name="kind"
              className="size-4 accent-(--accent)"
              checked={draft.kind === kind}
              onChange={() => change({ kind: kind as Draft["kind"] })}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {saved.answers.map(({ criterion }, n) => {
        const current = draft.answers[n];
        const heading = "criterion-" + criterion.id;
        return (
          <section key={criterion.id} aria-labelledby={heading}>
            <h2 id={heading}>{criterion.criterion}</h2>
            <p className="text-sm text-(--muted)">{criterion.method}</p>
            <Rating
              criterion={criterion}
              answer={current}
              change={(patch) => answer(criterion.id, patch)}
            />
            <Field id={"observations-" + criterion.id} label="Observations">
              <Textarea
                id={"observations-" + criterion.id}
                rows={3}
                maxLength={limit}
                value={current.observations}
                onChange={(e) =>
                  answer(criterion.id, { observations: e.target.value })
                }
              />
            </Field>
          </section>
        );
      })}
      {((draft.kind && draft.kind !== "interview") ||
        draft.exercise_result) && (
        <section>
          <Field id="exercise" label="Exercise result">
            <Textarea
              id="exercise"
              rows={3}
              maxLength={limit}
              value={draft.exercise_result}
              onChange={(e) => change({ exercise_result: e.target.value })}
            />
          </Field>
        </section>
      )}
      <section aria-label="Summary" className="evaluation-summary">
        <p>
          <strong>{averageLabel(saved)}</strong>
        </p>
        <Missing evaluation={saved} />
        {(error || refusal) && <p role="alert">{error || refusal}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span role="status" className="text-(--muted)">
            {state === "saving"
              ? "Saving…"
              : state === "unsaved"
                ? "Not saved yet"
                : saved.version
                  ? "Draft saved. Only you can see it."
                  : "Your answers are saved as you type."}
          </span>
          <button className="request-action" disabled={busy}>
            Submit evaluation
          </button>
        </div>
      </section>
      <dialog
        ref={dialog}
        className="decision"
        aria-labelledby="submit-title"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2 id="submit-title">Submit this evaluation?</h2>
        <p className="my-3 text-sm text-(--muted)">
          {averageLabel(saved)}. HR and the recruiter will see the report. You
          cannot change it afterwards, and your access to this application ends.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="request-action"
            disabled={busy}
            onClick={submit}
          >
            {busy ? "Submitting…" : "Submit"}
          </button>
        </div>
      </dialog>
    </form>
  );
}
