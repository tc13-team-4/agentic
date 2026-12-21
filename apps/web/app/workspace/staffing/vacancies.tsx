import { Plus, Trash2, UsersRound } from "lucide-react";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { emptyLocation, vacancyTotal, type StaffingRequest } from "./schema";
import { RequestField } from "./details";

const rowLayout =
  "grid grid-cols-[minmax(0,1fr)_30%_40px] items-start gap-2 sm:gap-4";

export function Vacancies() {
  const {
    control,
    trigger,
    formState: { errors },
  } = useFormContext<StaffingRequest>();
  const { fields, append, remove } = useFieldArray({
    control,
    name: "vacancies",
  });
  const rows = useWatch({ control, name: "vacancies" });
  return (
    <div className="space-y-3">
      <div
        aria-hidden="true"
        className={rowLayout + " mb-2 text-sm font-medium"}
      >
        <span>Location</span>
        <span>Vacancies</span>
      </div>
      {fields.map((field, index) => (
        <div key={field.id} className={rowLayout}>
          <RequestField
            hideLabel
            name={`vacancies.${index}.location`}
            label={`Location ${index + 1}`}
            placeholder="City or site"
          />
          <RequestField
            hideLabel
            name={`vacancies.${index}.count`}
            numeric
            label={`Vacancies ${index + 1}`}
          />
          <button
            type="button"
            className="grid size-10 place-items-center rounded-md text-(--muted) hover:bg-(--danger-wash) hover:text-(--danger-strong) disabled:invisible"
            aria-label={`Remove location ${index + 1}`}
            disabled={fields.length === 1}
            onClick={() => {
              remove(index);
              if (errors.vacancies) void trigger("vacancies");
            }}
          >
            <Trash2 size={17} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="flex min-h-10 items-center gap-2 text-sm font-medium text-(--accent) hover:underline"
        onClick={() => append(emptyLocation)}
      >
        <Plus size={17} />
        Add location
      </button>
      <output className="mt-6 flex items-center gap-2 rounded-lg bg-(--wash) px-4 py-3 text-sm font-medium">
        <UsersRound size={17} />
        Total vacancies
        <strong className="ml-auto min-w-0 text-right text-lg wrap-anywhere tabular-nums">
          {vacancyTotal(rows) ?? "—"}
        </strong>
      </output>
    </div>
  );
}
