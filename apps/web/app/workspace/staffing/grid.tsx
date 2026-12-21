import { Suggestions } from "./suggestions";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { Textarea } from "@doxa/ui";
import {
  type Criterion,
  type StaffingRequest,
  methods,
  uncovered,
  gridGaps,
} from "./schema";

export function Criteria({
  rows,
  edit,
}: {
  rows: Criterion[];
  edit?: (i: number) => void;
}) {
  if (!rows.length) return null;
  return (
    <div className="criteria text-sm">
      <div className="criterion-row bg-(--wash) text-xs font-medium text-(--muted)">
        <span>Skill</span>
        <span>Criterion</span>
        <span>Method</span>
      </div>
      {rows.map((c, i) => (
        <div key={i} className="relative border-t border-(--line)">
          <details>
            <summary className="criterion-row cursor-pointer hover:bg-(--wash)">
              <span>{c.skill}</span>
              <strong className="font-medium">{c.criterion}</strong>
              <span className="text-(--muted)">{c.method}</span>
            </summary>
            <dl className="space-y-2 px-5 py-4">
              {[...c.anchors, "Unable to assess"].map((anchor, j) => (
                <div key={j} className="flex gap-3">
                  <dt className="w-6 shrink-0 font-medium">
                    {j === 5 ? "N/A" : j + 1}
                  </dt>
                  <dd>{anchor || "Missing guidance"}</dd>
                </div>
              ))}
            </dl>
          </details>
          {edit && (
            <button
              type="button"
              className="quiet absolute top-1 right-1 size-10"
              aria-label={"Edit criterion " + (i + 1)}
              onClick={() => edit(i)}
            >
              <Pencil size={15} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function Editor({
  skills,
  row,
  close,
  apply,
  remove,
}: {
  skills: string[];
  row?: Criterion;
  close: () => void;
  apply: (value: Criterion) => void;
  remove: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      className="criterion-editor"
      aria-label="Criterion editor"
      ref={dialog}
      onClose={close}
    >
      <div className="flex items-center justify-between">
        <h2>{row ? "Edit criterion" : "Add criterion"}</h2>
        <button
          type="button"
          aria-label="Close editor"
          className="quiet size-10"
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
      <form
        className="mt-4 grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const data = new FormData(e.currentTarget);
          const criterion = String(data.get("criterion")).trim();
          if (!criterion) {
            const field = e.currentTarget.querySelector("textarea")!;
            field.setCustomValidity("Describe the behavior to assess.");
            field.reportValidity();
            return;
          }
          apply({
            skill: String(data.get("skill")),
            criterion,
            method: data.get("method") as Criterion["method"],
            anchors: data.getAll("anchor").map((v) => String(v).trim()),
          });
        }}
      >
        <label>
          Skill
          <select
            name="skill"
            required
            defaultValue={
              row ? (skills.includes(row.skill) ? row.skill : "") : skills[0]
            }
          >
            {row && !skills.includes(row.skill) && (
              <option disabled value="">
                Choose a new skill
              </option>
            )}
            {skills.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Criterion
          <Textarea
            rows={2}
            name="criterion"
            onInput={(e) => e.currentTarget.setCustomValidity("")}
            required
            defaultValue={row?.criterion}
            placeholder="What observable behavior will you assess?"
          />
        </label>
        <label>
          Method
          <select name="method" defaultValue={row?.method}>
            {methods.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <fieldset className="grid gap-3">
          <legend className="mb-1 font-medium">Scoring guidance</legend>
          <p className="text-sm">
            Describe what each score looks like. Use N/A when the assessor
            cannot observe the skill.
          </p>
          {[
            "Falls short",
            "Developing",
            "Meets expectations",
            "Exceeds expectations",
            "Exceptional",
          ].map((level, i) => (
            <label className="flex items-center gap-3" key={level}>
              {i + 1}
              <Textarea
                name="anchor"
                aria-label={"Score " + (i + 1)}
                rows={1}
                placeholder={level}
                defaultValue={row?.anchors[i]}
              />
            </label>
          ))}
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {row && (
            <button
              type="button"
              className="quiet"
              onClick={() => (confirm ? remove() : setConfirm(true))}
            >
              <Trash2 size={16} />
              {confirm ? "Confirm removal" : "Remove"}
            </button>
          )}
          <button className="request-action ml-auto">Apply criterion</button>
        </div>
      </form>
    </dialog>
  );
}

export function Grid({ finalizing = false }: { finalizing?: boolean } = {}) {
  const { control, setValue } = useFormContext<StaffingRequest>();
  const r = useWatch({ control }) as StaffingRequest;
  const [index, setIndex] = useState<number | null>(null);
  const skills = [...r.essential, ...r.preferred];
  function update(items: Criterion[]) {
    setValue("criteria", items, { shouldDirty: true });
    setIndex(null);
  }
  const gaps = gridGaps(r);
  return (
    <div className="space-y-5">
      <p className="text-sm">
        Use the same criteria and scoring guidance for every applicant.{" "}
        {!finalizing && "Finalize the grid after HR approval."}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <strong className="text-sm font-medium">
          {r.essential.length - uncovered(r).length} of {r.essential.length}{" "}
          essential skills covered
        </strong>
        <button
          type="button"
          disabled={!skills.length}
          className="secondary disabled:opacity-50"
          onClick={() => setIndex(r.criteria.length)}
        >
          <Plus size={16} />
          Add criterion
        </button>
      </div>
      {!finalizing && <Suggestions field="criteria" />}
      <Criteria rows={r.criteria} edit={setIndex} />
      {gaps.length > 0 && (
        <ul className="notice">
          {gaps.map((gap, i) => (
            <li key={i}>{gap}</li>
          ))}
        </ul>
      )}
      {index !== null &&
        createPortal(
          <Editor
            skills={skills}
            row={r.criteria[index]}
            close={() => setIndex(null)}
            apply={(value) => {
              const rows = [...r.criteria];
              rows[index] = value;
              update(rows);
            }}
            remove={() => update(r.criteria.filter((_, i) => index !== i))}
          />,
          document.body,
        )}
    </div>
  );
}
